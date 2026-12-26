import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { cellTotal } from "../algebra/StructuralSize.js";
import { comparisonFor, unwrapGroup } from "../ir/SemanticExpression.js";
import { evaluatedEntries } from "../ir/ExpressionEvaluation.js";
import { collectWrittenNames } from "./LoopControlVariables.js";
import { stateFacts } from "./StateSpaceFacts.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { InternalCall } from "../algebra/InternalCall.js";

const id = node => unwrapGroup(node)?.type === T.IDENTIFIER ? unwrapGroup(node).name : null;
const literal = node => unwrapGroup(node)?.type === T.NUMBER_LITERAL ? unwrapGroup(node).value : null;
const length = value => Cost.call(S.LENGTH, [value]);

// Una escritura de celda no cambia el ancho si el para la mantiene
// estrictamente dentro de ESA fila. No vale Longitud(M[0]) para M[i][j].
function boundedCell(target, loop, matrices) {
    if (loop?.type !== T.FOR_STATEMENT || target.indexes.length !== 2 ||
        !matrices.has(target.identifier.name)) return false;
    const [row, col] = target.indexes.map(id);
    if (!row || !col || col === row || id(loop.initializer.left) !== col ||
        literal(loop.initializer.right) !== 0) return false;
    const written = collectWrittenNames(loop.body);
    if (written.has(row) || written.has(col) || written.has(target.identifier.name)) return false;
    const guard = comparisonFor(loop.condition, col);
    const end = guard?.bound;
    if (guard?.operator !== "<=" || end.type !== T.BINARY_EXPRESSION ||
        end.operator !== "-" || literal(end.right) !== 1) return false;
    const call = unwrapGroup(end.left);
    const arg = unwrapGroup(call?.arguments?.[0]);
    return call?.identifier?.name === S.LENGTH && arg?.type === T.ACCESS &&
        arg.identifier.name === target.identifier.name && arg.indexes.length === 1 &&
        id(arg.indexes[0]) === row;
}

// Sólo conservar formas que no pueden cambiar, ni siquiera por una fila
// compartida. Ante un escape sin contrato, dejar que el análisis normal de
// efectos decida; no suponer que no hay alias.
function stableBindings(body, matrices, readOnly, localTables) {
    const writes = new Map();
    function visit(node, loop) {
        if (!node || typeof node !== "object" || node.type === T.FUNCTION_DECLARATION) return true;
        if (node.type === T.FUNCTION_CALL && !readOnly.has(node.identifier.name)) return false;
        const targets = node.type === T.READ_STATEMENT ? node.identifiers :
            node.type === T.ASSIGNMENT ? [node.left] : [];
        for (const target of targets) {
            if (target.type === T.ACCESS) {
                if (!localTables?.has(target.identifier.name) &&
                    !boundedCell(target, loop, matrices)) return false;
            } else {
                writes.set(target.name, (writes.get(target.name) ?? 0) + 1);
            }
        }
        const nested = node.type === T.FOR_STATEMENT || node.type === T.WHILE_STATEMENT;
        return evaluatedEntries(node).every(([key, child]) => key === "location" ||
            visit(child, nested ? node : loop));
    }
    return visit(body, null) ? writes : null;
}

function loopIndex(loop) {
    const body = loop.body.statements;
    const last = body.at(-1);
    const counted = loop.type === T.FOR_STATEMENT;
    const index = counted ? id(loop.initializer.left) :
        last?.type === T.ASSIGNMENT && id(last.left);
    if (!index || !comparisonFor(loop.condition, index)) return null;
    // En un mientras sólo se asocia el índice antes de su actualización final.
    return collectWrittenNames(counted ? body : body.slice(0, -1)).has(index) ? null : index;
}

function shapeOf(node, shapes, indices, sites, projections) {
    if (node.type === T.IDENTIFIER) return shapes.get(node.name);
    if (node.type === T.FUNCTION_CALL && node.identifier.name === S.COPY) {
        return sites.get(node.arguments[0]);
    }
    if (node.type === T.ARRAY_EXPRESSION) {
        const items = node.elements.map(item => sites.get(item));
        const rows = items.map(shape => shape?.length);
        const result = { length: Cost.constant(rows.length), size: literalSize(node.elements, items) };
        if (rows.length && rows.every(Boolean)) {
            result.rows = rows;
            result.sizes = items.map(sizeOf);
            const first = canonicalCostExpressionKey(rows[0]);
            if (rows.every(width => canonicalCostExpressionKey(width) === first)) result.uniform = rows[0];
        }
        return result;
    }
    if (node.type === T.FUNCTION_CALL) {
        const projection = projections.get(node.identifier.name);
        if (!projection) return null;
        const shape = sites.get(node.arguments[projection.source]);
        if (projection.index == null) return shape;
        const at = node.arguments[projection.index];
        return at && rowShape(shape, at, indices);
    }
    if (node.type !== T.ACCESS) return null;
    let shape = shapes.get(node.identifier.name);
    for (const at of node.indexes) {
        shape = rowShape(shape, at, indices);
        if (!shape) return null;
    }
    return shape;
}

/**
 * Los elementos de todos los niveles de una forma: lo que recorre `Copiar`. Dos
 * posiciones de una entrada pueden tener la misma fila, que se recorre una sola vez;
 * por eso sus filas sólo dan una cota superior. Es null si no se conoce algún nivel.
 *
 * @returns {{ low: any, high: any }|null}
 */
function sizeOf(shape) {
    if (shape.size !== undefined) return shape.size;
    const rows = Array.from({ length: Math.max(0, (shape.rank ?? 1) - 1) }, (_, level) => cellTotal(shape.input, level + 2));
    return { low: shape.length, high: rows.length ? Cost.sum([shape.length, ...rows]) : shape.length };
}

function literalSize(elements, shapes) {
    const length = Cost.constant(elements.length);
    const nested = elements.map((item, index) => shapes[index] ? sizeOf(shapes[index]) : isScalar(item) ? NOTHING : null);
    if (nested.some(size => size == null)) return null;
    const [low, high] = ["low", "high"].map(bound => add([length, ...nested.map(size => size[bound])]));
    return { low, high: canonicalCostExpressionKey(low) === canonicalCostExpressionKey(high) ? low : high };
}

const NOTHING = Object.freeze({ low: Cost.constant(0), high: Cost.constant(0) });

function add(terms) {
    const fixed = terms.reduce((sum, term) => term.kind === "constant" ? sum + term.value : sum, 0);
    const varying = terms.filter(term => term.kind !== "constant");
    return varying.length ? Cost.sum([Cost.constant(fixed), ...varying]) : Cost.constant(fixed);
}

/** Lo que nunca es un arreglo: un nombre, una posición, una llamada o un `o` pueden serlo. */
function isScalar(node) {
    return ![T.IDENTIFIER, T.ACCESS, T.FUNCTION_CALL, T.LOGICAL_EXPRESSION].includes(unwrapGroup(node).type);
}

function rowShape(matrix, at, indices) {
    if (!matrix?.rows && !matrix?.input) return null;
    const position = literal(at);
    if (Number.isSafeInteger(position) && position >= 0) {
        if (matrix.rows) {
            return matrix.rows[position] && { length: matrix.rows[position], size: matrix.sizes[position] };
        }
        return subarray(matrix, Cost.call(InternalCall.ROW_WIDTH, [matrix.input, Cost.constant(position)]));
    }
    if (matrix.uniform && position === null) return { length: matrix.uniform, size: null };
    const offset = unwrapGroup(at);
    const shifted = offset.type === T.BINARY_EXPRESSION && offset.operator === "-" && literal(offset.right) === 1;
    const index = id(shifted ? offset.left : offset);
    if (!indices.has(index)) return null;
    const data = matrix.input ?? Cost.call(InternalCall.ROW_LENGTHS, matrix.rows);
    const key = shifted ? Cost.difference(Cost.symbol(index), Cost.constant(1)) : Cost.symbol(index);
    const width = Cost.call(InternalCall.ROW_WIDTH, [data, key]);
    return matrix.input ? subarray(matrix, width) : { length: width, size: null };
}

// El ancho queda ligado a la ruta de índices, no a una columna común.
// Sólo se proyectan más niveles si el parámetro declara ese rango.
function subarray(matrix, width) {
    return matrix.rank > 2
        ? { length: width, input: width, rank: matrix.rank - 1 }
        : { length: width };
}

function analyzeScope(body, parameters, readOnly, measures, projections) {
    const matrices = new Set(parameters.filter(p => p.dimensions?.length === 2).map(p => p.identifier.name));
    // Una tabla auxiliar nueva no invalida los anchos de la entrada.
    // No reutilizar, en cambio, el tamaño cero del literal tras llenarla.
    const localTables = parameters.some(p => p.dimensions?.length >= 2) &&
        body.statements?.some(s => s.type === T.ASSIGNMENT && s.right.type === T.ARRAY_EXPRESSION)
        ? stateFacts({ body, parameters }, new Set())?.cells : null;
    const writes = stableBindings(body, matrices, readOnly, localTables);
    if (!writes) return;
    const initial = new Map();
    const sites = new WeakMap();
    for (const parameter of parameters) {
        const name = parameter.identifier.name;
        if (!parameter.dimensions?.length || writes.has(name)) continue;
        const input = Cost.symbol(name);
        const rank = parameter.dimensions.length;
        initial.set(name, { length: length(input), input: rank >= 2 ? input : null, rank });
    }
    function visit(node, shapes, indices) {
        if (!node || typeof node !== "object" || node.type === T.FUNCTION_DECLARATION) return;
        if (node.type === T.BLOCK) shapes = new Map(shapes);
        const loop = node.type === T.FOR_STATEMENT || node.type === T.WHILE_STATEMENT;
        for (const [key, value] of evaluatedEntries(node)) {
            if (key === "location") continue;
            if (loop && key === "body") {
                const index = loopIndex(node);
                const active = new Set(indices);
                for (const name of collectWrittenNames(node)) active.delete(name);
                if (index) active.add(index);
                visit(value, shapes, active);
            } else visit(value, shapes, indices);
        }
        if (node.type === T.ASSIGNMENT && id(node.left) && writes.get(node.left.name) === 1) {
            const shape = sites.get(node.right);
            if (shape && !localTables?.has(node.left.name)) shapes.set(node.left.name, shape);
        }
        const shape = node.type === T.GROUP_EXPRESSION ? sites.get(node.expression) :
            shapeOf(node, shapes, indices, sites, projections);
        if (shape) {
            const size = sizeOf(shape);
            sites.set(node, shape);
            measures.lengths.set(node, shape.length);
            if (size) measures.sizes.set(node, size);
        }
    }
    visit(body, initial, new Set());
}

/**
 * Claves por sitio del AST: un nombre local no puede filtrarse a otra función ni de
 * una rama a la siguiente. No se altera el AST compartido.
 *
 * @returns {{ lengths: WeakMap<any, any>, sizes: WeakMap<any, { low: any, high: any }> }}
 * `lengths`: la longitud exterior de un arreglo. `sizes`: los elementos de todos sus niveles.
 */
export function structuralMeasures(ast, readOnly, projections = new Map()) {
    const measures = { lengths: new WeakMap(), sizes: new WeakMap() };
    for (const node of ast.statements) {
        if (node.type === T.FUNCTION_DECLARATION) analyzeScope(node.body, node.parameters ?? [], readOnly, measures, projections);
    }
    analyzeScope(ast.statements, [], readOnly, measures, projections);
    return measures;
}
