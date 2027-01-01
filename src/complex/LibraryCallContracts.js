import { NodeTypes as T } from "../ast/core/NodeTypes.js";
import { decodeLanguageStringLiteral } from "../language/StringLiteralSemantics.js";
import { StandardLibraryCost as Model, getStandardLibraryDefinition } from "../standard-library/StandardLibraryCatalog.js";
import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { someCostPart } from "./algebra/CostExpressionParts.js";
import { unwrapGroup } from "./ir/SemanticExpression.js";
import { LibraryModule, StandardFunctionName as S, libraryModuleOf } from "../standard-library/LibraryNames.js";
import { COST_UNIT } from "./algebra/CostUnit.js";
import { receivingFunction } from "./algebra/InternalNameMark.js";
import { memoryCallContract } from "./memory/MemoryCallContracts.js";
import { isMemoryCall } from "./memory/MemoryNames.js";

const C = COST_UNIT;

function scaledLibraryCost(model, size) {
    if (model === Model.CONSTANT) return C;
    if (size.kind === "constant" && size.value <= 1) return C;
    if (model === Model.N_LOG_N) return Cost.group(Cost.product([size, Cost.logarithm(size)]));
    if (model === Model.LOG_N) return Cost.logarithm(size);
    return size;
}

// Marcador algebraico, no es una llamada ni una conversión numérica de CLRS.
export const LENGTH_VALUE = "dato de longitud";
const exact = cost => ({ low: cost, high: cost });
const unknown = name => Cost.unknown("Biblioteca: no se demostró el tamaño del argumento de " + name + ".");
const unknownRows = name => Cost.unknown("Biblioteca: no se demostró cuántos elementos tienen los arreglos que copia " + name + ".");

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
            // `Mapear` da un elemento por cada uno de los que había.
            if (receivingFunction(name) === S.MAP) return resultLength(node.arguments[0], facts, depth + 1);
            if (![S.COPY, S.SORT, S.REVERSE, S.SUBSTRING, S.APPEND, S.INSERT, S.FILL, S.REPEAT, S.PAD_START, S.PAD_END].includes(name)) return null;
            const size = resultLength(node.arguments[0], facts, depth + 1);
            if (!size) return null;
            if (WRITTEN_LENGTH[name]) return writtenLength(node, size, facts);
            if (name === S.SUBSTRING) return sliceExtent(node.arguments, size, facts);
            if (name === S.APPEND || name === S.INSERT) {
                return size.kind === "constant" ? Cost.constant(size.value + 1) : Cost.sum([size, Cost.constant(1)]);
            }
            return size;
        }
        default: return null;
    }
}

const SAME_LENGTH = new Set([S.COPY, S.SORT, S.REVERSE]);

/** Cuánto puede medir como mucho un arreglo, si no se sabe exactamente: el que da `Filtrar`. `facts.bound`: lo mismo de una variable. */
export function resultBound(source, facts) {
    const known = resultLength(source, facts);
    if (known) return known;
    const node = unwrapGroup(source);
    if (node?.type === T.IDENTIFIER) return facts.bound?.(node.name) ?? null;
    return node?.type === T.FUNCTION_CALL &&
        (SAME_LENGTH.has(node.identifier.name) || [S.MAP, S.FILTER].includes(receivingFunction(node.identifier.name)))
        ? resultBound(node.arguments[0], facts) : null;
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

/** Cuánto mide lo que dan estas funciones, con la longitud de lo que reciben y una cantidad, que es su último argumento o el segundo. */
const WRITTEN_LENGTH = Object.freeze({
    [S.REPEAT]: repeated,
    [S.PAD_START]: longest,
    [S.PAD_END]: longest,
    [S.FILL]: longest
});

/** Si lo que da una llamada mide lo que diga una cantidad, y no lo que medía algo que recibe. */
export const writesNewLength = node => node.type === T.FUNCTION_CALL && Object.hasOwn(WRITTEN_LENGTH, node.identifier.name);

/** Si da un arreglo nuevo con los elementos de otro: todos, o sólo algunos. */
export const gathersElements = node => node.type === T.FUNCTION_CALL && [S.MAP, S.FILTER].includes(receivingFunction(node.identifier.name));

function repeated(size, times) {
    const known = [size, times].find(part => part.kind === "constant");
    const other = known === size ? times : size;
    if (known == null) return Cost.product([size, times]);
    if (other.kind === "constant") return Cost.constant(known.value * other.value);
    return known.value === 0 ? known : known.value === 1 ? other : Cost.product([known, other]);
}

function longest(size, width) {
    return size.kind === "constant" && width.kind === "constant"
        ? Cost.constant(Math.max(size.value, width.value)) : Cost.maximum([size, width]);
}

function writtenLength(call, size, facts) {
    const { name } = call.identifier;
    const amount = amountOf(call, name === S.FILL ? 2 : 1, facts);
    return amount && WRITTEN_LENGTH[name](size, amount);
}

/** Lo que vale una cantidad justo antes de la llamada, o null si no se sabe. */
function amountOf(call, position, facts) {
    const amount = facts.valueOf?.(call.arguments[position], call);
    // Una cantidad que no es un entero desde cero es un error al ejecutar.
    if (amount == null || someCostPart(amount, part => part.kind === "unknown") ||
        amount.kind === "constant" && !(Number.isSafeInteger(amount.value) && amount.value >= 0)) return null;
    return amount.kind === "constant" ? amount : Cost.maximum([Cost.constant(0), amount]);
}

/** `Rellenar` escribe en cada posición. Si el valor es un arreglo, además lo copia en cada una. */
function fillCost(call, facts) {
    const count = amountOf(call, 2, facts);
    if (!count) return exact(unknown(S.FILL));
    const only = scaledLibraryCost(Model.LINEAR_K, count);
    const isArray = facts.isArray(call, 1);
    if (isArray === false) return exact(only);
    const row = rowSize(call, facts);
    if (!row) return { low: only, high: Cost.sum([count, unknownRows(S.FILL)]) };
    const [low, high] = [row.low, row.high].map(size => scaledLibraryCost(Model.LINEAR_K, withRows(count, size)));
    return isArray === null ? { low: only, high } : row.low === row.high ? exact(high) : { low, high };
}

const GROWS_WITH_LENGTH = new Set([Model.LINEAR_N, Model.N_LOG_N, Model.LOG_N]);

/** De un arreglo que mide como mucho algo se sabe lo que cuesta recorrerlo como mucho. */
function boundedContract(call, model, facts) {
    const bound = GROWS_WITH_LENGTH.has(model) && !(call.identifier.name === S.COPY && facts.holdsArrays(call))
        ? resultBound(call.arguments[0], facts) : null;
    return bound && { low: C, high: scaledLibraryCost(model, bound) };
}

const isConstant = (expression, value) => expression?.kind === "constant" && expression.value === value;

/** Una posición por cada fila, y lo que mide cada una. */
const withRows = (count, size) => repeated(size.kind === "constant" ? Cost.constant(size.value + 1) : Cost.sum([size, Cost.constant(1)]), count);

/** Los elementos de todos los niveles del arreglo que se copia en cada posición. */
function rowSize(call, facts) {
    const value = unwrapGroup(call.arguments[1]);
    const known = facts.structuralSizes?.get(value);
    if (known) return known;
    const length = resultLength(value, facts);
    if (!length) return null;
    if (!facts.holdsArrays(call, 1)) return { low: length, high: length };
    // Una matriz recién creada con otro `Rellenar`.
    if (value.type !== T.FUNCTION_CALL || value.identifier.name !== S.FILL || !isConstant(resultLength(value.arguments[0], facts), 0)) return null;
    const row = rowSize(value, facts);
    return row && { low: withRows(length, row.low), high: withRows(length, row.high) };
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

/** `Reemplazar` lee la cadena y escribe el texto nuevo cada vez que encuentra el viejo, o una sola `ReemplazarPrimero`. */
function replaceCost(call, size, facts) {
    const low = scaledLibraryCost(Model.LINEAR_N, size);
    const added = resultLength(call.arguments[2], facts);
    if (!added) return { low, high: unknown(call.identifier.name) };
    if (added.kind === "constant") return exact(low);
    const times = call.identifier.name === S.REPLACE ? withRows(size, added) : added;
    return { low, high: Cost.sum([size, times]) };
}

/** Las que leen un archivo entero: su costo es lo que mida, y no se sabe sin abrirlo. */
const READS_WHOLE_FILE = new Set([S.READ_FILE, S.READ_BYTES, S.COPY_FILE, S.MOVE_FILE]);

/**
 * Trabajo propio de la operación para entradas válidas. Las cotas distintas
 * no se convierten en Θ por el hecho de que la función sea incorporada.
 *
 * @param {any} call
 * @param {{
 *   length: (name: string) => any, number: (node: any) => number|null,
 *   holdsArrays: (call: any, position?: number) => boolean, isArray?: (call: any, position: number) => boolean|null,
 *   structuralSizes?: WeakMap<any, { low: any, high: any }>,
 *   valueOf: (argument: any, call: any) => any, [key: string]: any
 * }} facts
 * `holdsArrays`: si puede haber arreglos dentro de un argumento, que si no se dice es el primero.
 * `isArray`: si un argumento es un arreglo; null, si no se sabe.
 * `valueOf`: lo que vale un argumento, en función de la entrada.
 * `structuralSizes`: los elementos de todos los niveles de un arreglo, si se conocen.
 */
export function libraryCallContract(call, facts) {
    const name = call.identifier.name;
    const model = getStandardLibraryDefinition(name)?.cost;
    if (libraryModuleOf(name) === LibraryModule.TESTING) {
        return exact(Cost.unknown(`Biblioteca de pruebas: el trabajo de ${name} no se mide, porque no es parte del algoritmo.`));
    }
    if (isMemoryCall(name)) return memoryCallContract(call, facts);
    if (model == null) return null;
    if (model === Model.CONSTANT) return exact(C);
    if (READS_WHOLE_FILE.has(name)) {
        return exact(Cost.unknown("Biblioteca: los bytes del archivo no se deducen de la longitud de su ruta."));
    }
    if (name === S.FILL) return fillCost(call, facts);
    const arg = call.arguments[model === Model.LINEAR_M ? 1 : 0];
    const size = resultLength(arg, facts);
    if (name === S.SUBSTRING) return sliceCost(call, size, facts);
    if (!size) return boundedContract(call, model, facts) ?? exact(unknown(name));
    if (WRITTEN_LENGTH[name]) {
        const length = writtenLength(call, size, facts);
        return exact(length ? scaledLibraryCost(Model.LINEAR_N, length) : unknown(name));
    }
    if (model === Model.N_PLUS_M) {
        const other = resultLength(call.arguments[1], facts);
        if (!other) return exact(unknown(name));
        return exact(size.kind === "constant" && other.kind === "constant"
            ? scaledLibraryCost(Model.LINEAR_N, Cost.constant(size.value + other.value)) : Cost.sum([size, other]));
    }
    // Si dentro no hay otros arreglos, la copia recorre sólo la longitud exterior.
    if (name === S.COPY && facts.holdsArrays(call)) {
        const nested = facts.structuralSizes?.get(arg);
        if (!nested) return { low: size, high: Cost.sum([size, unknownRows(S.COPY)]) };
        const high = scaledLibraryCost(model, nested.high);
        return { low: nested.low === nested.high ? high : scaledLibraryCost(model, nested.low), high };
    }
    if (name === S.INSERT || name === S.REMOVE) return spliceCost(call, size, facts);
    if (name === S.REPLACE || name === S.REPLACE_FIRST) return replaceCost(call, size, facts);
    const high = scaledLibraryCost(model, size);
    if (size.kind === "constant") return exact(high);
    // Paran en el primer carácter distinto.
    if (name === S.STARTS_WITH || name === S.ENDS_WITH) return { low: C, high };
    if ([S.INDEX_OF, S.LAST_INDEX_OF, S.CONTAINS].includes(name)) {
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
