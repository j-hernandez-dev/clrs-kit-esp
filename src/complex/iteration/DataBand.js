import { NodeTypes as T } from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { comparisonFor, semanticGuard, unwrapGroup } from "../ir/SemanticExpression.js";
import { fullSize, id, isCell, lengthArgument, num, range } from "./StateSpaceFacts.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

function clipped(expr, operation, cell) {
    if (expr?.type !== T.FUNCTION_CALL || expr.identifier.name !== operation) return null;
    const [a, b] = expr.arguments;
    return cell(a) ? unwrapGroup(b) : cell(b) ? unwrapGroup(a) : null;
}

// Orienta las comparaciones respecto del dato sin confundir dos filas.
// Sólo se admiten las condiciones que los dos testigos satisfacen.
function constraints(guard, cell, capacity) {
    const result = { lower: null, upper: false, capacity };
    function visit(expr) {
        const node = semanticGuard(expr);
        if (node?.operator === "&&") return visit(node.left) && visit(node.right);
        const side = cell(node?.left) ? "left" : cell(node?.right) ? "right" : null;
        if (!side) return false;
        const key = "#element";
        const relation = comparisonFor({ ...node, [side]: { type: T.IDENTIFIER, name: key } }, key);
        const value = num(relation?.bound);
        const name = id(relation?.bound);
        if (relation?.operator === ">=" && (value === 0 || value === 1)) {
            result.lower = Math.max(result.lower ?? 0, value);
        } else if (relation?.operator === ">" && value === 0) {
            result.lower = 1;
        } else if (relation?.operator === "<=" && name && (!result.capacity || result.capacity === name)) {
            result.upper = true;
            result.capacity = name;
        } else return false;
        return true;
    }
    return !guard || visit(guard) ? result : null;
}

// Costos de franjas de estados. Un extremo depende del dato de la fila
// actual y el otro de una capacidad independiente, no de otra celda.
// Una longitud de arreglo no acota la magnitud de sus elementos.
export function dataBand(outer, facts) {
    const rows = range(outer);
    const extent = fullSize(rows);
    if (!extent) return null;
    const source = id(lengthArgument(id(extent) ? facts.initial(id(extent), outer) : extent));
    if (facts.ranks.get(source) !== 1) return null;
    const cell = expr => isCell(expr, source, rows.index);
    const [statement, extra] = outer.body.statements;
    if (extra) return null;
    const branch = statement?.type === T.IF_STATEMENT ? statement : null;
    if (branch && (branch.elseBlock || branch.elseIfBranches.length ||
        branch.thenBlock.statements.length !== 1)) return null;
    const loop = branch ? branch.thenBlock.statements[0] : statement;
    const interval = range(loop);
    if (!interval || interval.index === rows.index) return null;
    const { low, high } = interval;
    const from = clipped(low, S.MAXIMUM, cell);
    const to = clipped(high, S.MINIMUM, cell);
    const suffix = cell(low) || num(from) === 0 || num(from) === 1;
    if (!suffix && (num(low) !== 0 || !(to || cell(high)))) return null;
    const bound = id(suffix ? high : to);
    // Un dato sin recortar puede recibir su cota de la rama. No sustituir
    // por ella un extremo diferente (p. ej., W² o Minimo(P[i], 2)).
    if (!bound && (suffix || to)) return null;
    const guard = branch?.condition;
    const known = constraints(guard, cell, bound);
    const capacity = known?.capacity;
    if (facts.ranks.get(capacity) !== 0) return null;
    const width = Cost.symbol(capacity);
    const all = Cost.sum([width, Cost.constant(1)]);
    const bounded = !suffix || known.lower != null || from != null;
    const first = known.lower ?? 0;
    const skip = suffix && !known.upper;
    return {
        loop, guard,
        limit: bounded ? all : null,
        cheap: `todos los valores de ${source} iguales a ${suffix ? capacity + (skip ? " + 1" : "") : first}`,
        costly: `todos los valores de ${source} iguales a ${suffix ? "1" : capacity}`,
        minCount: Cost.constant(suffix ? (skip ? 0 : 1) : first + 1),
        maxWitness: suffix ? width : all,
        evidence: [
            `El índice avanza una unidad hacia un extremo fijo de la fila de ${source}.`,
            bounded ? `La guarda o el recorte limita la franja a ${capacity} + 1 estados.`
                : `Sin una cota inferior para los valores de ${source}, la franja puede superar ${capacity} + 1 estados.`
        ]
    };
}
