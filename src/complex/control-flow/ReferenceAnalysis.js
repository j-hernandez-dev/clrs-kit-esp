import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { ANY, BLOCK_WRITERS, analyzeReferenceFlow } from "../abstract-domain/ReferenceMemory.js";
import { unwrapGroup } from "../ir/SemanticExpression.js";
import { CHANGING } from "../../standard-library/ArrayFunctions.js";
import { getStandardLibraryDefinition } from "../../standard-library/StandardLibraryCatalog.js";
import { isMemoryArray } from "../memory/MemoryNames.js";
import { arrayRanks } from "./ArrayRanks.js";
import { ControlFlowGraphBuilder } from "./ControlFlowGraphBuilder.js";

/** El código de fuera de las funciones, como si fuera una más. */
const PROGRAM = "<global>";
/** Escribir con un puntero cambia lo que hay en un bloque, pero no cuánto mide ningún arreglo. */
const isBlockWrite = node => node.type === T.FUNCTION_CALL && BLOCK_WRITERS.has(node.identifier.name);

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
    const rankOf = arrayRanks(ast);
    /** Las instrucciones y llamadas de cada función que pueden cambiar un arreglo. */
    const mutations = new Map();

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
        const own = new Set((fn.parameters ?? []).map(item => item.identifier.name));
        const changing = [];
        for (const block of graph.blocks) {
            for (const node of block.astNodes) {
                const targets = node.type === T.READ_STATEMENT ? node.identifiers : node.type === T.ASSIGNMENT ? [node.left] : [];
                if (node.type === T.IDENTIFIER) names.add(node.name);
                for (const target of targets) {
                    if (target.type === T.IDENTIFIER) own.add(target.name);
                    else changing.push(target);
                }
                if (node.type === T.FUNCTION_CALL) {
                    const callee = functions.get(node.identifier.name);
                    if (callee && depth < 32) analyze(callee, depth + 1);
                    if (callee || CHANGING.has(node.identifier.name) || BLOCK_WRITERS.has(node.identifier.name)) changing.push(node);
                }
            }
        }
        const isProgram = fn.identifier.name === PROGRAM;
        const outer = isProgram ? [] : [...names].filter(item =>
            !own.has(item) && !functions.has(item) && !getStandardLibraryDefinition(item) && !isMemoryArray(item));

        mutations.set(name, changing);
        const result = analyzeReferenceFlow(graph, summaries, { globals: outer, isProgram, rankOf: item => rankOf(fn, item) });
        const parameters = (fn.parameters ?? []).filter(item => rankOf(fn, item.identifier.name) > 0)
            .map(item => item.identifier.name);
        const fallback = { names: new Set([...names, ...parameters]), parameters: new Set(parameters) };
        summaries.set(name, result?.returns ?? null);
        for (const block of graph.blocks) {
            const state = result?.incoming.get(block.id);
            const point = state ? { memory: result.memory, state, valuesByName: result.valuesByName } : { fallback };
            for (const node of block.astNodes) sites.set(node, point);
        }
    }

    for (const fn of functions.values()) analyze(fn, 0);
    if (globals.length) {
        analyze({ identifier: { name: PROGRAM }, body: { statements: globals } }, 0);
    }

    function describe(node, receiver, path = []) {
        const point = sites.get(node);
        const result = point?.memory
            ? point.memory.describe(point.state, node, summaries, receiver, path)
            : {
                names: new Set(point?.fallback.names), parameters: new Set(point?.fallback.parameters),
                definite: new Set(), rows: [], globals: new Set([ANY])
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

    /**
     * Los arreglos globales y los parámetros que cambia cada función, también por medio
     * de las que llama. Es un punto fijo creciente: el orden del archivo no importa.
     */
    const changes = new Map();
    function summarizeChanges(counts) {
        const summary = new Map([...functions.keys()].map(name => [name, { globals: new Set(), positions: new Set() }]));
        const changed = (name, { globals: outer, parameters }) => {
            const own = summary.get(name);
            const before = own.globals.size + own.positions.size;
            outer.forEach(item => own.globals.add(item));
            functions.get(name).parameters?.forEach((parameter, position) => {
                if (parameters.has(parameter.identifier.name)) own.positions.add(position);
            });
            return own.globals.size + own.positions.size > before;
        };

        for (let isStable = false; !isStable;) {
            isStable = true;
            for (const name of functions.keys()) {
                for (const node of (mutations.get(name) ?? []).filter(counts)) {
                    const callee = node.type === T.FUNCTION_CALL ? summary.get(node.identifier.name) : null;
                    const refs = callee
                        ? [{ globals: callee.globals, parameters: new Set() },
                            ...[...callee.positions].filter(at => node.arguments[at]).map(at => describe(node.arguments[at], false))]
                        : [node.type === T.FUNCTION_CALL ? describe(node.arguments[0], false) : describe(node, true)];
                    for (const item of refs) if (changed(name, item)) isStable = false;
                }
            }
        }

        return summary;
    }

    function changesOf(name, isLength) {
        if (!functions.has(name)) return {};
        if (!changes.has(isLength)) changes.set(isLength, summarizeChanges(node => !isLength || !isBlockWrite(node)));
        return changes.get(isLength).get(name);
    }

    /**
     * Las variables que en esta llamada pueden ser un arreglo global que cambia la función.
     * `isLength`: sólo si puede cambiar cuánto mide.
     */
    function changedBy(call, { isLength = false } = {}) {
        const names = new Set();
        const point = sites.get(call);
        const { globals: outer = [] } = changesOf(call.identifier.name, isLength);
        for (const name of outer) {
            const known = name !== ANY && point?.memory;
            const found = known ? point.memory.describeReferences(point.state, point.memory.global(point.state, name)).names
                : point?.memory ? [...point.state.keys()].filter(key => typeof key === "string") : point?.fallback.names ?? [];
            for (const item of found) names.add(item);
        }
        return names;
    }

    return Object.freeze({
        changedBy,
        argument: (node, path) => describe(node, false, path),
        receiver: target => describe(target, true),
        /**
         * Los nombres con los que la función lee, antes o después, lo que cambia una escritura
         * en ese sitio o, si es un argumento, la llamada que lo recibe.
         */
        readersOf(node, { isArgument = false } = {}) {
            const point = sites.get(node);
            if (!point?.memory) return point?.fallback.names ?? new Set();
            const state = new Map(point.state);
            const refs = point.memory.value(state, node, summaries, !isArgument);
            return point.memory.readers(isArgument ? point.memory.reachable(state, refs) : refs, point.valuesByName);
        },
        relation(site, left, right) {
            const point = sites.get(site);
            return point?.memory?.relation(point.state, left, right, summaries) ?? "may";
        },
        /** ¿Puede haber arreglos dentro del que recibe esta llamada en una posición? */
        holdsArrays(call, position = 0) {
            const point = sites.get(call);
            return call.copied?.holdsArrays !== false && (point?.memory?.holdsArrays(point.state, call.arguments[position], summaries) ?? true);
        },
        /** Si lo que recibe esta llamada en una posición es un arreglo; null, si no se sabe. */
        isArray(call, position) {
            const point = sites.get(call);
            return point?.memory?.isArray(point.state, call.arguments[position], summaries) ?? null;
        }
    });
}
