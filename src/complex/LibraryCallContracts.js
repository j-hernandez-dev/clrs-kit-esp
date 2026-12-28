import { NodeTypes as T } from "../ast/core/NodeTypes.js";
import { decodeLanguageStringLiteral } from "../language/StringLiteralSemantics.js";
import { StandardLibraryCost as Model, getStandardLibraryDefinition } from "../standard-library/StandardLibraryCatalog.js";
import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { unwrapGroup } from "./ir/SemanticExpression.js";
import { LibraryModule, StandardFunctionName as S, libraryModuleOf } from "../standard-library/LibraryNames.js";
import { COST_UNIT } from "./algebra/CostUnit.js";

const C = COST_UNIT;

function scaledLibraryCost(model, size) {
    if (model === Model.CONSTANT) return C;
    if (size.kind === "constant" && size.value <= 1) return C;
    if (model === Model.N_LOG_N) return Cost.group(Cost.product([size, Cost.logarithm(size)]));
    if (model === Model.TWO_N) return Cost.group(Cost.product([Cost.constant(2), size]));
    return size;
}

// Marcador algebraico, no es una llamada ni una conversión numérica de CLRS.
export const LENGTH_VALUE = "dato de longitud";
/** Con lo que `isolatePointers` sustituye cada operación con punteros. No es un nombre de CLRS. */
export const POINTER_ACCESS = "*";
/** Lo que libera una función al terminar, que no está escrito en ninguna línea: ver `exposeReleases`. */
export const AUTOMATIC_RELEASE = "liberación automática";
/** La llamada a un método: a cuál se sabe al ejecutar. */
export const METHOD_CALL = ".";
const exact = cost => ({ low: cost, high: cost });
const unknown = name => Cost.unknown("Biblioteca: no se demostró el tamaño del argumento de " + name + ".");
const UNKNOWN_ROWS = Cost.unknown("Biblioteca: no se demostró cuántos elementos tienen los arreglos que contiene el argumento de " + S.COPY + ".");

// Longitud del valor, no trabajo de producirlo. Por ejemplo Copiar(A) tiene
// longitud Longitud(A); su recorrido se cobra en su propio sitio, no aquí.
export function resultLength(source, facts, depth = 0) {
    if (depth > 24) return null;
    const node = unwrapGroup(source);
    switch (node?.type) {
        case T.ARRAY_EXPRESSION: return Cost.constant(node.elements.length);
        case T.STRING_LITERAL: return Cost.constant(decodeLanguageStringLiteral(node.value).length);
        case T.IDENTIFIER: return facts.length(node.name);
        case T.ACCESS: {
            const proven = facts.structuralLengths?.get(node);
            if (proven) return proven;
            // Respaldo local cuando el análisis de formas no cubre toda la función.
            let row = facts.rows(node.identifier.name);
            for (const index of node.indexes) {
                if (row?.type !== T.ARRAY_EXPRESSION) return null;
                const at = facts.number(index);
                if (at == null) {
                    const width = row.elements[0]?.elements?.length;
                    return width != null && index === node.indexes.at(-1) &&
                        row.elements.every(item => item.elements?.length === width)
                        ? Cost.constant(width) : null;
                }
                row = unwrapGroup(row.elements[at]);
            }
            return row?.type === T.ARRAY_EXPRESSION || row?.type === T.STRING_LITERAL
                ? resultLength(row, facts, depth + 1) : null;
        }
        case T.FUNCTION_CALL: {
            const proven = facts.structuralLengths?.get(node);
            if (proven) return proven;
            const name = node.identifier.name;
            if (![S.COPY, S.SORT, S.REVERSE, S.SUBSTRING, S.APPEND, S.INSERT].includes(name)) return null;
            const size = resultLength(node.arguments[0], facts, depth + 1);
            if (!size) return null;
            if (name === S.SUBSTRING) return sliceExtent(node.arguments, size, facts);
            if (name === S.APPEND || name === S.INSERT) {
                return size.kind === "constant" ? Cost.constant(size.value + 1) : Cost.sum([size, Cost.constant(1)]);
            }
            return size;
        }
        default: return null;
    }
}

function relativeToEnd(source, array, facts) {
    const node = unwrapGroup(source);
    const owner = unwrapGroup(array);
    if (owner?.type !== T.IDENTIFIER) return null;
    const isLength = value => value?.type === T.FUNCTION_CALL && value.identifier.name === S.LENGTH &&
        unwrapGroup(value.arguments[0])?.name === owner.name;
    if (isLength(node)) return 0;
    if (node?.type === T.BINARY_EXPRESSION && node.operator === "-" && isLength(unwrapGroup(node.left))) {
        return facts.number(node.right);
    }
    return null;
}

// slice normaliza ambos extremos por separado y excluye el final.
function sliceExtent([text, begin, end], size, facts) {
    const start = facts.number(begin);
    const stop = end == null ? null : facts.number(end);
    const throughEnd = end == null || relativeToEnd(end, text, facts) === 0;
    if (start == null || (stop == null && !throughEnd)) return null;
    if (size.kind === "constant") {
        const n = size.value;
        const at = i => i < 0 ? Math.max(0, n + i) : Math.min(n, i);
        return Cost.constant(Math.max(0, (throughEnd ? n : at(stop)) - at(start)));
    }
    if (start === 0 && throughEnd) return size;
    if (stop === start || (stop != null && (start < 0) === (stop < 0) && stop < start)) {
        return Cost.constant(0);
    }
    return null;
}

// splice desplaza el sufijo, no el prefijo que precede al índice.
function spliceCost(call, size, facts) {
    const [array, index] = call.arguments;
    const removed = call.identifier.name === S.REMOVE ? 1 : 0;
    const offset = facts.number(index);
    const work = count => scaledLibraryCost(Model.LINEAR_N, Cost.constant(Math.max(0, count - removed)));
    if (offset != null && size.kind === "constant") {
        return exact(work(offset < 0 ? Math.min(size.value, -offset) : size.value - offset));
    }
    const distance = relativeToEnd(index, array, facts);
    if (distance != null) return exact(work(distance));
    if (offset == null) return { low: C, high: size };
    if (offset < 0) return exact(work(-offset));
    return exact(scaledLibraryCost(Model.LINEAR_N, size));
}

// Un límite conocido para la salida no es necesariamente un tamaño exacto.
// En particular, slice(s, 0, 3) puede devolver menos de tres caracteres.
function sliceCost(call, size, facts) {
    const [text, begin, end] = call.arguments;
    const extent = size && sliceExtent(call.arguments, size, facts);
    if (extent) return exact(scaledLibraryCost(Model.LINEAR_K, extent));
    const start = facts.number(begin);
    const stop = facts.number(end);
    const suffix = relativeToEnd(begin, text, facts);
    if ((start != null && start < 0) || (stop != null && stop >= 0) || suffix != null ||
        size?.kind === "constant") return exact(C);
    if (start != null && (stop != null || !end || relativeToEnd(end, text, facts) != null) && size) {
        return exact(size);
    }
    return { low: C, high: size ?? unknown(S.SUBSTRING) };
}

/**
 * Trabajo propio de la operación para entradas válidas. Las cotas distintas
 * no se convierten en Θ por el hecho de que la función sea incorporada.
 *
 * @param {any} call
 * @param {{
 *   length: (name: string) => any, number: (node: any) => number|null,
 *   holdsArrays: (call: any) => boolean, structuralSizes?: WeakMap<any, { low: any, high: any }>,
 *   [key: string]: any
 * }} facts
 * `holdsArrays`: si puede haber arreglos dentro del primer argumento.
 * `structuralSizes`: los elementos de todos los niveles de un arreglo, si se conocen.
 */
export function libraryCallContract(call, facts) {
    const name = call.identifier.name;
    const model = getStandardLibraryDefinition(name)?.cost;
    if (libraryModuleOf(name) === LibraryModule.TESTING) {
        return exact(Cost.unknown(`Biblioteca de pruebas: el trabajo de ${name} no se mide, porque no es parte del algoritmo.`));
    }
    if (name === POINTER_ACCESS) {
        return exact(Cost.unknown("Biblioteca de memoria: todavía no se estudia lo que cambia un puntero."));
    }
    if (name === METHOD_CALL) {
        return exact(Cost.unknown("Biblioteca de memoria: todavía no se mide la llamada a un método, que depende de la estructura."));
    }
    if (name === AUTOMATIC_RELEASE) {
        return exact(Cost.unknown("Biblioteca de memoria: todavía no se mide lo que se libera solo al terminar una función."));
    }
    if (libraryModuleOf(name) === LibraryModule.MEMORY) {
        return exact(Cost.unknown(`Biblioteca de memoria: el trabajo de ${name} todavía no se mide.`));
    }
    if (model == null) return null;
    if (model === Model.CONSTANT) return exact(C);
    if (name === S.READ_FILE) {
        return exact(Cost.unknown("Biblioteca: los bytes del archivo no se deducen de la longitud de su ruta."));
    }
    const arg = call.arguments[model === Model.LINEAR_M ? 1 : 0];
    const size = resultLength(arg, facts);
    if (name === S.SUBSTRING) return sliceCost(call, size, facts);
    if (!size) return exact(unknown(name));
    // Si dentro no hay otros arreglos, la copia recorre sólo la longitud exterior.
    if (name === S.COPY && facts.holdsArrays(call)) {
        const nested = facts.structuralSizes?.get(arg);
        if (!nested) return { low: size, high: Cost.sum([size, UNKNOWN_ROWS]) };
        const high = scaledLibraryCost(model, nested.high);
        return { low: nested.low === nested.high ? high : scaledLibraryCost(model, nested.low), high };
    }
    if (name === S.INSERT || name === S.REMOVE) return spliceCost(call, size, facts);
    const high = scaledLibraryCost(model, size);
    if (size.kind === "constant") return exact(high);
    if (name === S.INDEX_OF || name === S.CONTAINS) {
        return {
            low: C, high,
            at: oracle => {
                const match = oracle.lookup?.(call);
                if (match == null) return { low: C, high };
                return exact(match ? C : high);
            }
        };
    }
    // El orden de los datos puede abaratar la ordenación nativa.
    if (model === Model.N_LOG_N) return { low: size, high };
    return exact(high);
}
