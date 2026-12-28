import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { lengthSymbol } from "../../standard-library/LibraryNames.js";
import { walkEvaluated } from "../ir/ExpressionEvaluation.js";

/**
 * Variables escalares (y arreglos completos) que asigna un fragmento del AST.
 */
export function assignedVariables(node) {
    const names = new Set();

    walkEvaluated(node, current => {
        if (
            current.type === NodeTypes.ASSIGNMENT &&
            current.left?.type === NodeTypes.IDENTIFIER
        ) {
            names.add(current.left.name);
        }

        if (current.type === NodeTypes.READ_STATEMENT) {
            for (const target of current.identifiers ?? current.targets ?? []) {
                if (target?.type === NodeTypes.IDENTIFIER) {
                    names.add(target.name);
                } else if (target?.type === NodeTypes.ACCESS) {
                    // Leer un elemento puede extender el arreglo.
                    const name = target.identifier?.name;

                    if (name != null) {
                        names.add(lengthSymbol(name));
                    }
                }
            }
        }
    });

    return names;
}

/**
 * Longitudes que deben probarse invariantes. Una escritura directa sobre
 * un parámetro exige la misma comprobación que una escritura por alias.
 */
export function resizedArrays(node, parameterArrays, readOnlyCalls, references = null) {
    const names = new Set();

    walkEvaluated(node, current => {
        if (
            current.type === NodeTypes.ASSIGNMENT &&
            current.left?.type === NodeTypes.ACCESS
        ) {
            const name = current.left.identifier?.name;

            if (references) {
                for (const alias of references.receiver(current.left).names) names.add(alias);
            } else if (name != null && !parameterArrays.has(name)) {
                names.add(name);
            }
        }
        if (references && current.type === NodeTypes.READ_STATEMENT) {
            for (const target of current.identifiers ?? []) {
                if (target.type !== NodeTypes.ACCESS) continue;
                for (const alias of references.receiver(target).names) names.add(alias);
            }
        }

        if (
            current.type === NodeTypes.FUNCTION_CALL &&
            !readOnlyCalls.has(current.identifier?.name)
        ) {
            for (const argument of current.arguments ?? []) {
                if (references) {
                    for (const alias of references.argument(argument).names) names.add(alias);
                } else if (argument?.type === NodeTypes.IDENTIFIER) {
                    names.add(argument.name);
                }
            }
        }
    });

    return names;
}

/**
 * Símbolos cuyos hechos deja de valer un fragmento: variables que asigna y
 * longitudes de arreglos que pueden cambiar.
 */
export function changedSymbols(node, parameterArrays, readOnlyCalls, references = null) {
    return new Set([
        ...assignedVariables(node),
        ...[...resizedArrays(node, parameterArrays, readOnlyCalls, references)]
            .map(lengthSymbol)
    ]);
}

/**
 * Arreglos en los que se lee algo distinto después de una instrucción o de una llamada: también el que contiene
 * la fila que cambia, y los que se guardan dentro del que recibe una función.
 */
export function changedContents(node, references) {
    const targets = node.type === NodeTypes.ASSIGNMENT ? [node.left] : node.type === NodeTypes.READ_STATEMENT ? node.identifiers : [];
    const given = node.type === NodeTypes.FUNCTION_CALL ? node.arguments : [];

    return new Set([
        ...targets.filter(({ type }) => type === NodeTypes.ACCESS).flatMap(target => [...references.readersOf(target)]),
        ...given.flatMap(argument => [...references.readersOf(argument, { isArgument: true })])
    ]);
}

/**
 * Arreglos cuyos elementos puede cambiar un fragmento: destinos de
 * asignaciones y lecturas, y arreglos pasados a otra función.
 */
export function writtenArrays(node, readOnlyCalls, references = null) {
    const names = new Set();

    walkEvaluated(node, current => {
        const targets =
            current.type === NodeTypes.ASSIGNMENT
                ? [current.left]
                : current.type === NodeTypes.READ_STATEMENT
                    ? current.identifiers ?? current.targets ?? []
                    : [];

        for (const target of targets) {
            if (target?.type === NodeTypes.ACCESS) {
                const name = target.identifier?.name;

                if (name != null) {
                    names.add(name);
                }
                if (references) {
                    for (const alias of references.receiver(target).names) names.add(alias);
                }
            }
        }

        if (
            current.type === NodeTypes.FUNCTION_CALL &&
            !readOnlyCalls.has(current.identifier?.name)
        ) {
            for (const argument of current.arguments ?? []) {
                if (references) {
                    for (const alias of references.argument(argument).names) names.add(alias);
                } else if (argument?.type === NodeTypes.IDENTIFIER) {
                    names.add(argument.name);
                }
            }
            for (const name of references?.changedBy(current) ?? []) names.add(name);
        }
    });

    return names;
}
