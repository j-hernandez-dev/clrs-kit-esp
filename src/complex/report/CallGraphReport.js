import { functionOfCost } from "../algebra/CostName.js";
import { isMethodChoice } from "../algebra/InternalNameMark.js";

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

const isChoice = costName => isMethodChoice(functionOfCost(costName));

/** Si no se sabe a qué método se llama, se llama a todos los que puede ser. */
function outgoingCalls(graph, name) {
    return graph.outgoing(name).flatMap(call => isChoice(call.callee)
        ? graph.outgoing(call.callee).map(({ callee }) => ({ ...call, id: `${call.id}:${callee}`, callee }))
        : [call]);
}

function incomingCalls(graph, name) {
    return graph.incoming(name).flatMap(call => isChoice(call.caller)
        ? graph.incoming(call.caller).map(({ id, caller }) => ({ ...call, id: `${id}:${name}`, caller }))
        : [call]);
}
