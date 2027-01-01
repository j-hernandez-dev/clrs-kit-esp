import { costNameOf, functionOfCost } from "../algebra/CostName.js";
import { isMethodChoice, receivingFunction } from "../algebra/InternalNameMark.js";

/**
 * Las funciones que llama una función y las que la llaman, una relación por cada
 * pareja con el número de llamadas que tiene en el código.
 *
 * @returns {{ nodes: object[], edges: object[] }|null} `null` si no tiene ninguna.
 */
export function describeCallGraph(graph, vertex) {
    if (graph == null || vertex == null) {
        return null;
    }

    const calls = new Map([...outgoingCalls(graph, vertex.name), ...incomingCalls(graph, vertex.name)].map(call => [call.id, call]));
    const edges = new Map();

    for (const { id, caller, callee } of calls.values()) {
        const key = JSON.stringify([caller, callee]);

        if (edges.has(key)) {
            edges.get(key).calls += 1;
        } else {
            edges.set(key, { id, from: caller, to: callee, calls: 1 });
        }
    }

    if (edges.size === 0) {
        return null;
    }

    const names = new Set([vertex.name, ...[...edges.values()].flatMap(({ from, to }) => [from, to])]);

    return {
        nodes: [...names].map(name => {
            const item = graph.getVertex(name);

            return {
                id: name,
                label: item?.sourceName ?? functionOfCost(name),
                current: name === vertex.name,
                location: item?.node?.location ?? null
            };
        }),
        edges: [...edges.values()]
    };
}

/**
 * Las que añade el análisis no se enseñan:
 *
 * - la que elige entre varios métodos, y la que recorre un arreglo llamando a otra: se llama a las que llaman ellas;
 * - la versión de una función que recibe otra: se llama a esa función.
 */
const isSkipped = (graph, costName) => {
    const name = functionOfCost(costName);
    const own = receivingFunction(name);

    // Las que recorren un arreglo son de la biblioteca, y no están en el grafo.
    return isMethodChoice(name) || own !== null && !graph.getVertex(costNameOf(own));
};
const shownName = costName => {
    const own = receivingFunction(functionOfCost(costName));

    return own === null ? costName : costNameOf(own);
};

/** La función y todas sus versiones. */
const versionsOf = (graph, name) => graph.vertices.map(vertex => vertex.name).filter(known => known === name || shownName(known) === name);

function outgoingCalls(graph, name) {
    return versionsOf(graph, name).flatMap(version => graph.outgoing(version))
        .flatMap(call => followed(graph, call, "callee", item => graph.outgoing(item.callee)));
}

function incomingCalls(graph, name) {
    return versionsOf(graph, name).flatMap(version => graph.incoming(version))
        .flatMap(call => followed(graph, call, "caller", item => graph.incoming(item.caller)));
}

/** Las llamadas que hay en lugar de una que no se enseña. Puede volver a sí misma, si la función recorre un arreglo de arreglos. */
function followed(graph, call, end, next, seen = new Set()) {
    if (!isSkipped(graph, call[end])) { return [{ ...call, id: [...seen, call.id].join(":"), caller: shownName(call.caller), callee: shownName(call.callee) }]; }
    if (seen.has(call[end])) { return []; }

    const inside = new Set([...seen, call[end]]);

    return next(call).flatMap(item => followed(graph, { ...call, id: item.id, [end]: item[end] }, end, next, inside));
}
