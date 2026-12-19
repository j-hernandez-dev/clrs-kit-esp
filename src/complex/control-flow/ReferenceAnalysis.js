import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { analyzeReferenceFlow } from "../abstract-domain/ReferenceMemory.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { ControlFlowGraphBuilder } from "./ControlFlowGraphBuilder.js";

/**
 * Identidades por sitio, no por ortografía. Una función se analiza en su
 * ámbito; sus retornos se instancian con las referencias de cada llamada.
 */
export function analyzeReferences(ast, controlFlow = null) {
    const builder = new ControlFlowGraphBuilder();
    const functions = new Map();
    const globals = [];
    const summaries = new Map();
    const sites = new WeakMap();

    for (const statement of ast?.statements ?? []) {
        if (statement.type === T.FUNCTION_DECLARATION) {
            functions.set(statement.identifier.name, statement);
        } else {
            globals.push(statement);
        }
    }

    function analyze(fn, depth) {
        const name = fn.identifier.name;
        if (summaries.has(name)) return;
        // Una arista recursiva o una cadena excesiva tiene retorno desconocido.
        summaries.set(name, null);
        const graph = controlFlow?.getGraph?.(fn) ?? builder.build(fn);
        const names = new Set();
        for (const block of graph.blocks) {
            for (const node of block.astNodes) {
                if (node.type === T.IDENTIFIER) names.add(node.name);
                if (node.type === T.FUNCTION_CALL && depth < 32) {
                    const callee = functions.get(node.identifier.name);
                    if (callee) analyze(callee, depth + 1);
                }
            }
        }

        const result = analyzeReferenceFlow(graph, summaries);
        const parameters = (fn.parameters ?? []).filter(item => item.dimensions?.length)
            .map(item => item.identifier.name);
        const fallback = { names: new Set([...names, ...parameters]), parameters: new Set(parameters) };
        summaries.set(name, result?.returns ?? null);
        for (const block of graph.blocks) {
            const state = result?.incoming.get(block.id);
            const point = state ? { memory: result.memory, state } : { fallback };
            for (const node of block.astNodes) sites.set(node, point);
        }
    }

    for (const fn of functions.values()) analyze(fn, 0);
    if (globals.length) {
        analyze({ identifier: { name: "<global>" }, body: { statements: globals } }, 0);
    }

    function describe(node, receiver, path = []) {
        const point = sites.get(node);
        const result = point?.memory
            ? point.memory.describe(point.state, node, summaries, receiver, path)
            : {
                names: new Set(point?.fallback.names), parameters: new Set(point?.fallback.parameters),
                definite: new Set(), rows: []
            };

        // Incluso al unir varias referencias B sigue siendo B en este sitio.
        const value = unwrapGroup(node);
        const direct = receiver && value?.indexes?.length === 1 ? value.identifier : value;
        if (!path.length && direct?.type === T.IDENTIFIER) {
            result.names.add(direct.name);
            result.definite.add(direct.name);
        }
        return result;
    }

    return Object.freeze({
        argument: (node, path) => describe(node, false, path),
        receiver: target => describe(target, true),
        relation(site, left, right) {
            const point = sites.get(site);
            return point?.memory?.relation(point.state, left, right, summaries) ?? "may";
        }
    });
}
