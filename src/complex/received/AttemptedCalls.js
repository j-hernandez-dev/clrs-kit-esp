import { NodeTypes as N } from "../../ast/core/NodeTypes.js";
import { unwrapGroup } from "../../ast/expressions/unwrapGroup.js";
import { walkAST } from "../../ast/visitors/walkAST.js";
import { CallTargets } from "../../semantic/CallTargets.js";
import { createSemanticModel } from "../../semantic/createSemanticModel.js";
import { LibraryModule, MemoryFunctionName as M, StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { endsCaller } from "../errors/EndingFunctions.js";
import { call, identifier, parameter, withChanges } from "../ir/SyntaxNodes.js";

/** Para que cada nodo tenga su lugar: ninguna línea de un programa es tan larga. */
const FIRST_COLUMN = 4000;

/**
 * Escribe `Intentar(Retirar, [100, 20])` como lo que hace, llamar a `Retirar(100, 20)`. Esa llamada lleva una señal, `isAttempt`:
 * si falla, da NULO. Si los argumentos no están escritos ahí, no se sabe cuáles son, y se queda como está.
 *
 * Lo que tenía dueño y quedó a medias se libera al fallar. No se cuenta, porque no es más de lo que costó reservarlo. Si la función
 * puede haber sacado de fuera un bloque con otros dentro, no se sabe cuánto es, y también se queda como está.
 *
 * @param {any} ast Programa.
 * @param {import("../../semantic/SemanticModel.js").SemanticModel|null} [semanticModel] el del mismo árbol, si se conoce.
 */
export function followAttempts(ast, semanticModel = null) {
    if (!usesTry(ast)) { return ast; }

    const model = semanticModel ?? (ast.includes?.some(({ path }) => path.value === LibraryModule.MEMORY) ? createSemanticModel(ast) : null);
    const taken = ownersTaken(ast, model);
    const rebuild = node => {
        if (Array.isArray(node)) {
            const items = node.map(rebuild);

            return items.every((item, index) => item === node[index]) ? node : items;
        }
        if (node === null || typeof node !== "object") { return node; }

        const changes = {};

        for (const [key, value] of Object.entries(node)) {
            const rebuilt = key === "location" ? value : rebuild(value);

            if (rebuilt !== value) { changes[key] = rebuilt; }
        }

        const changed = Object.keys(changes).length === 0 ? node : withChanges(node, changes);

        return node.type === N.FUNCTION_CALL && isTry(node, model) ? attempted(node, changed, taken) : changed;
    };

    return rebuild(ast);
}

/** Si el programa usa la de la biblioteca: una suya que se llame igual es otra. */
function usesTry(ast) {
    let isUsed = false, isOwn = false;

    walkAST(ast, node => {
        isUsed ||= node.type === N.FUNCTION_CALL && node.identifier.name === S.TRY;
        isOwn ||= node.type === N.FUNCTION_DECLARATION && node.identifier.name === S.TRY ||
            node.type === N.PARAMETER && node.identifier.name === S.TRY || node.type === N.ASSIGNMENT && node.left.name === S.TRY;
    });

    return isUsed && !isOwn;
}

const isTry = ({ identifier: node }, model) => node.name === S.TRY && (model === null || model.getSymbol(node)?.library !== undefined);

function attempted(node, { arguments: [received, list] }, taken) {
    const given = unwrapGroup(list);

    return received.type !== N.IDENTIFIER || given.type !== N.ARRAY_EXPRESSION || taken(node) ? withChanges(node, { arguments: [received, list] })
        : { ...call(received.name, given.elements, node), identifier: received, isAttempt: true };
}

/** Si la función de una llamada puede fallar cuando ya sacó de fuera un bloque con dueño. */
function ownersTaken(ast, model) {
    if (model === null || !model.usesLibraryName(M.TRANSFER)) { return () => false; }

    const targets = new CallTargets(ast, model);
    const calledBy = node => [...targets.of(node) ?? [], ...targets.receivedBy(node)];
    const isLibrary = node => node.type === N.FUNCTION_CALL && model.getSymbol(node.identifier)?.library !== undefined;
    /** Las funciones en las que pasa algo, también por medio de otras. */
    const functionsThat = does => {
        const found = new Set();

        for (let size = -1; size !== found.size;) {
            size = found.size;
            targets.declarations.forEach(declaration => { if (contains(declaration.body, node => does(node, declaration) || calledBy(node).some(other => found.has(other)))) { found.add(declaration); } });
        }

        return found;
    };
    const ends = node => isLibrary(node) && endsCaller(node.identifier.name);
    const takes = (node, declaration) => isLibrary(node) && node.identifier.name === M.TRANSFER && !isOwnName(unwrapGroup(node.arguments[0]), declaration);
    const ending = functionsThat(ends), taking = functionsThat(takes);
    const failsAfterTaking = declaration => {
        const { statements } = declaration.body;
        const first = statements.findIndex(statement => contains(statement, node => takes(node, declaration) || calledBy(node).some(other => taking.has(other))));

        return first >= 0 && contains(statements.slice(first), node => ends(node) || calledBy(node).some(other => ending.has(other)));
    };

    return node => {
        const reached = new Set(targets.receivedBy(node));

        for (const declaration of reached) {
            if (failsAfterTaking(declaration)) { return true; }
            walkAST(declaration.body, inner => { if (isCall(inner)) { calledBy(inner).forEach(other => reached.add(other)); } });
        }

        return false;
    };
}

const isCall = ({ type }) => type === N.FUNCTION_CALL || type === N.METHOD_CALL;

/** Si alguna llamada de un código cumple algo. */
function contains(code, isIt) {
    let isFound = false;

    walkAST(code, node => { isFound ||= isCall(node) && isIt(node); });

    return isFound;
}

/** Si es una variable que declara la función, o que recibe. */
function isOwnName(node, { body, parameters }) {
    let isOwn = node.type === N.IDENTIFIER && parameters.some(({ identifier: { name } }) => name === node.name);

    walkAST(body, inner => { isOwn ||= node.type === N.IDENTIFIER && inner.type === N.ASSIGNMENT && inner.left.type === N.IDENTIFIER && inner.left.name === node.name; });

    return isOwn;
}

/**
 * La función que hace lo que `Intentar` con otra, escrita en CLRS. La de `Intentar(Retirar, [100, 20])`:
 *
 *     Intentar(valor1, valor2)
 *         resultado = Retirar(valor1, valor2)
 *         retornar resultado
 *
 * Su llamada lleva la misma señal: el error con el que termine no sale de aquí (ver `ErrorFlow.js`).
 *
 * @param {{ name: string, received: string, ranks: number[], location: any }} options `received`: cómo se llama la otra. `ranks`:
 * cuántos niveles de arreglos tiene cada uno de sus argumentos.
 */
export function attemptedCall({ name, received, ranks, location }) {
    let column = FIRST_COLUMN;
    const here = () => ({ location: { ...location, startColumn: column += 1 } });
    const values = ranks.map((_, index) => `valor${index + 1}`);

    return {
        type: N.FUNCTION_DECLARATION, identifier: identifier(name, { location }), method: null, location,
        parameters: values.map((value, index) => parameter({ name: value, dimensions: ranks[index] }, { location })),
        body: {
            type: N.BLOCK, ...here(), statements: [
                {
                    type: N.ASSIGNMENT, left: identifier("resultado", here()), ...here(),
                    right: { ...call(received, values.map(value => identifier(value, here())), here()), isAttempt: true }
                },
                { type: N.RETURN_STATEMENT, expression: identifier("resultado", here()), ...here() }
            ]
        }
    };
}
