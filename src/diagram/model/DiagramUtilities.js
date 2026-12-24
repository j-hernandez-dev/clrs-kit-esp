import { NodeTypes } from "../../ast/core/NodeTypes.js";

// Operaciones puras del grafo de flujo.

/**
 * Identificador del ámbito de cada función, en el orden del programa. Repetir un
 * nombre es un error, pero el diagrama se sigue viendo mientras se corrige: cada
 * declaración necesita el suyo. Un nombre CLRS no puede contener un guion.
 */
export function getFunctionScopes(statements) {
    const scopes = new Map(), counts = new Map();
    for (const statement of statements ?? []) {
        if (statement.type !== NodeTypes.FUNCTION_DECLARATION) { continue; }
        const name = statement.identifier?.name ?? "anonymous";
        const count = (counts.get(name) ?? 0) + 1;
        counts.set(name, count);
        scopes.set(statement, `function_${name}${count > 1 ? `-${count}` : ""}`);
    }
    return scopes;
}

export function sortSubgraphEdges(subgraph) {
    if (!subgraph?.edges) {
        return;
    }

    const getNumber = id =>
        Number(
            String(id).replace("N", "")
        );

    subgraph.edges.sort((a, b) => {
        const sourceDifference =
            getNumber(a.source) -
            getNumber(b.source);

        if (sourceDifference !== 0) {
            return sourceDifference;
        }

        return (
            getNumber(a.target) -
            getNumber(b.target)
        );
    });
}

export function isTerminal(nodeId, diagram) {
    if (!nodeId) {
        return false;
    }

    const node = diagram.nodes.findLast(
        item => item.id === nodeId
    );

    return node?.type === "return";
}

/**
 * Indica si un bloque conserva una salida desde la que puede continuar el
 * flujo. Un bloque vacío continúa de forma implícita; uno no vacío con
 * `last === null` terminó dentro de una estructura anidada (por ejemplo, un
 * condicional cuyas ramas retornan) y no debe producir una unión huérfana.
 */
export function blockFallsThrough(
    block,
    diagram
) {
    if (typeof block?.fallsThrough === "boolean") {
        return block.fallsThrough;
    }

    if (!block?.first) {
        return true;
    }

    return Boolean(block.last) &&
        !isTerminal(block.last, diagram);
}
