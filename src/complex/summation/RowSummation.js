import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { costExpressionKey } from "../algebra/CostExpression.js";
import { cellTotal, rowMeasures } from "../algebra/StructuralSize.js";
import { InternalCall } from "../algebra/InternalCall.js";

const zero = node => node.kind === "constant" && node.value === 0;

// Σ (a + b·anchoFila(M,i)) = a·Longitud(M) + b·celdas(M). No se
// intercambia la suma con potencias, mínimos ni con productos de dos
// términos variables. Una fila vacía aún aporta el trabajo fijo a.
export function sumRowWork({ lower, upper, step, term, index }, containsIndex, simplify) {
    if (lower.kind !== "constant" || ![0, 1].includes(lower.value) || step !== 1) return null;
    const variable = node => node?.kind === "symbol" && node.name === index;
    const width = node => {
        if (node.kind !== "call" || node.name !== InternalCall.ROW_WIDTH) return false;
        const key = node.args[1];
        return zero(lower) ? variable(key) : key?.kind === "difference" && variable(key.left) &&
            key.right.kind === "constant" && key.right.value === 1;
    };
    let count = null;
    function sum(node) {
        // Al cerrar otra dimensión, Σ_i celdas(M[i], d) cuenta las
        // posiciones de nivel d + 1. El rango debe ser el de M completo.
        const nested = node.kind === "call" && node.name === InternalCall.CELL_COUNT;
        const row = nested ? node.args[0] : node;
        if (width(row)) {
            const matrix = row.args[0];
            if (containsIndex(matrix, index)) return null;
            const sizes = rowMeasures(matrix);
            if (!sizes) return null;
            const end = zero(lower) ? simplify(Cost.difference(sizes.count, Cost.constant(1))) : sizes.count;
            if (costExpressionKey(end) !== costExpressionKey(upper)) return null;
            count = sizes.count;
            return nested ? cellTotal(matrix, (node.args[1]?.value ?? 2) + 1) : sizes.total;
        }
        if (node.kind === "maximum" && node.expressions.length === 2 &&
            node.expressions.some(zero) && node.expressions.some(width)) {
            return sum(node.expressions.find(width));
        }
        if (node.kind === "group") return sum(node.expression);
        if (node.kind !== "sum" && node.kind !== "product") return null;
        const fixed = [];
        const varying = [];
        for (const item of node.terms ?? node.factors) {
            if (!containsIndex(item, index)) fixed.push(item);
            else {
                const total = sum(item);
                if (!total) return null;
                varying.push(total);
            }
        }
        if (!varying.length) return null;
        if (node.kind === "product") return varying.length === 1 ? Cost.product([...fixed, ...varying]) : null;
        if (fixed.length) varying.unshift(Cost.product([count, Cost.sum(fixed)]));
        return Cost.sum(varying);
    }
    return sum(term);
}
