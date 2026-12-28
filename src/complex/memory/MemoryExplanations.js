import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { unwrapGroup } from "../../ast/expressions/GroupExpressionNode.js";
import { costNameOf } from "../algebra/CostName.js";
import { calledFunctionName, isReadValueName, withoutInternalMark } from "../algebra/InternalNameMark.js";
import { walkEvaluated } from "../ir/ExpressionEvaluation.js";
import { givesSameBlock, MemoryName } from "./MemoryNames.js";

/** Por qué no se conoce un costo que depende de la memoria. */
export const MemoryReason = Object.freeze({
    /** Un ciclo o una recursión que van de un nodo a otro: nada dice cuántos hay. */
    LINKED_LOOP: "CLRS_ITERATION_LINKED_STRUCTURE",
    LINKED_RECURSION: "CLRS_RECURRENCE_LINKED_STRUCTURE",
    /** Un ciclo que termina según un dato que puede cambiar con otro puntero o en otra función. */
    MEMORY_LOOP: "CLRS_ITERATION_MEMORY_VALUE",
    /** Un costo que depende de un dato así, que recibe otra función. */
    MEMORY_VALUE: "CLRS_ASYMPTOTIC_MEMORY_VALUE",
    RELEASED: "CLRS_MEMORY_BLOCKS_UNRESOLVED",
    COUNT: "CLRS_MEMORY_COUNT_UNRESOLVED"
});

/**
 * Las asignaciones que pueden haber dado a una variable el valor que tiene antes de una instrucción.
 *
 * @typedef {(name: string, node: any) => readonly any[]} DefinitionsOf
 */

/**
 * Por qué no se conocen las vueltas de un ciclo que depende de la memoria, o null si no depende.
 *
 * @param {any} loop
 * @param {DefinitionsOf} definitionsOf
 * @returns {{ code: string, message: string }|null}
 */
export function explainLoop(loop, definitionsOf) {
    const { condition, body } = loop;
    const [names] = usedIn(condition);
    const assigned = new Map();

    walkEvaluated(body, node => {
        if (node.type === N.ASSIGNMENT && node.left.type === N.IDENTIFIER) {
            assigned.set(node.left.name, [...assigned.get(node.left.name) ?? [], node.right]);
        }
    });

    const next = [...names].map(name => findNext(name, assigned)).find(text => text !== null);

    if (next !== undefined) {
        return { code: MemoryReason.LINKED_LOOP, message: `El ciclo pasa de un nodo a otro con «${next}», y el programa no dice cuántos hay.` };
    }

    const read = [condition, loop.initializer?.right].map(expression => readBehind(expression, loop, definitionsOf)).find(text => text !== null);

    return read === undefined ? null
        : { code: MemoryReason.MEMORY_LOOP, message: `El número de vueltas depende de ${describeDatum(read)}` };
}

/**
 * Por qué no se conoce un costo que conserva esos valores, o null si ninguno es de la memoria.
 *
 * @param {readonly string[]} names
 * @returns {{ code: string, message: string }|null}
 */
export function explainValues(names) {
    const read = names.find(isReadValueName);

    return read === undefined ? null
        : { code: MemoryReason.MEMORY_VALUE, message: `El costo depende de ${describeDatum(withoutInternalMark(calledFunctionName(read)))}` };
}

/** Los campos se conocen por su nombre; de lo demás, ni siquiera se sabe en qué bloque está. */
const describeDatum = text =>
    `«${text}», un dato de la memoria ${/^[\p{L}\p{N}_.]+$/u.test(text) ? "que otro puntero u otra función pueden cambiar." : "que no se conoce."}`;

/**
 * El dato de la memoria del que sale un valor, también a través de variables; null, si no sale de ninguno.
 *
 * @param {any} expression
 * @param {any} node la instrucción que lo usa
 * @param {DefinitionsOf} definitionsOf
 * @param {Set<any>} [seen]
 * @returns {string|null} cómo se lee en el programa
 */
export function readBehind(expression, node, definitionsOf, seen = new Set()) {
    // De un arreglo importa cuánto mide, y no lo que contiene.
    if (expression == null || unwrapGroup(expression).type === N.ARRAY_EXPRESSION) { return null; }

    const [names, read] = usedIn(expression);

    if (read.length > 0) { return read[0]; }

    for (const definition of [...names].flatMap(name => definitionsOf(name, node))) {
        if (!seen.has(definition)) {
            seen.add(definition);

            const found = readBehind(definition.right, definition, definitionsOf, seen);

            if (found !== null) { return found; }
        }
    }

    return null;
}

/**
 * Lo mismo para una función que se llama a sí misma, también a través de otras.
 *
 * @param {any} node su nodo de costo
 * @returns {{ code: string, message: string, location: any }|null}
 */
export function explainRecursion({ functionName, functionCallComponent, callSites = [] }) {
    const members = new Set([costNameOf(functionName ?? ""), ...functionCallComponent?.names ?? []]);

    for (const { name, node } of callSites) {
        const next = members.has(costNameOf(name)) ? node.arguments.map(argument => readBy(argument)?.text).find(text => text !== undefined) : undefined;

        if (next !== undefined) {
            return {
                code: MemoryReason.LINKED_RECURSION, location: node.location,
                message: `La llamada pasa a otro nodo con «${next}», y el programa no dice cuántos hay.`
            };
        }
    }

    return null;
}

/** Las variables de una expresión y lo que se lee de la memoria en ella. */
function usedIn(expression) {
    const names = new Set();
    const read = [];

    walkEvaluated(expression, node => {
        if (node.type === N.ACCESS && node.text !== undefined) { read.push(node.text); } else if (node.type === N.IDENTIFIER) { names.add(node.name); }
    });

    return /** @type {[Set<string>, string[]]} */ ([names, read]);
}

/** Lo que se lee con un puntero para guardarlo o pasarlo, también si se presta o se transfiere. */
function readBy(node) {
    const source = unwrapGroup(node);

    return source?.type === N.FUNCTION_CALL && givesSameBlock(source.identifier.name) ? readBy(source.arguments[0])
        : source?.identifier?.name === MemoryName.CONTENTS ? source : null;
}

/** Con qué avanza una variable en cada vuelta: `x.siguiente`, también a través de otras como `s = x.siguiente`. */
function findNext(name, assigned, seen = new Set()) {
    seen.add(name);

    for (const value of assigned.get(name) ?? []) {
        const read = readBy(value);
        const source = unwrapGroup(value);
        const next = read !== null ? read.text
            : source.type === N.IDENTIFIER && !seen.has(source.name) ? findNext(source.name, assigned, seen) : null;

        if (next !== null) { return next; }
    }

    return null;
}
