import { costExpressionKey } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";
import { isFloorOrCeiling } from "../algebra/InternalCall.js";

// Descomponer únicamente X + d con d constante entero. No identificar
// medidas independientes por el orden que les asigna el clasificador.
function shifted(node) {
    if (!node) return null;
    if (node.kind === "group") return shifted(node.expression);
    if (node.kind === "difference" && Number.isSafeInteger(node.right.value)) {
        const left = shifted(node.left);
        if (left) return { base: left.base, offset: left.offset - node.right.value };
    }
    if (node.kind === "sum" && node.terms.length === 2) {
        const shift = node.terms.find(term => Number.isSafeInteger(term.value));
        if (shift) {
            const other = shifted(node.terms.find(term => term !== shift));
            if (other) return { base: other.base, offset: other.offset + shift.value };
        }
    }
    if (node.kind === "symbol" || node.kind === "call" && node.name === S.LENGTH &&
        node.args.length === 1 && node.args[0].kind === "symbol") return { base: node, offset: 0 };
    return null;
}

function unwrap(node) {
    if (node.kind === "group") return unwrap(node.expression);
    if (node.kind === "call" && isFloorOrCeiling(node.name) && node.args.length === 1) {
        return unwrap(node.args[0]);
    }
    if (node.kind === "maximum" && node.expressions.length === 2 &&
        node.expressions.some(term => term.kind === "constant" && term.value === 0)) {
        const other = node.expressions.find(term => term.kind !== "constant" || term.value !== 0);
        if (other) return unwrap(other);
    }
    return node;
}

// Sólo equivalencia asintótica de la suma completa, no igualdad término
// a término. Para 1 ≤ j = i+d ≤ N, Σ log_b(N/j) = Θ(N): el bloque
// j ≤ N/b aporta Ω(N) y agrupar por potencias de b da O(N).
// Σ N/j = Θ(N log N). Un redondeo o el recorte en cero conservan ambos
// resultados. No se generaliza a denominadores que puedan cruzar cero.
export function ratioSeries({ index, lower, upper, term, step }) {
    if (!Number.isSafeInteger(step) || lower.kind !== "constant" ||
        !Number.isSafeInteger(lower.value)) return null;
    const limit = shifted(upper);
    if (!limit || limit.base.name === index || limit.base.args?.[0].name === index) return null;
    const measure = limit.base;
    let found = false;

    // Sustituir cada sumando por su media asintótica. Sólo es lineal
    // cuando se suma o se multiplica por factores ajenos al índice.
    function average(node) {
        if (node.kind === "constant" && node.value > 0 ||
            node.kind === "symbol" && node.name !== index) return { value: node, indexed: false };
        if (node.kind === "group") return average(node.expression);
        if (node.kind === "sum" || node.kind === "product") {
            const items = (node.terms ?? node.factors).map(average);
            if (items.some(item => !item)) return null;
            const indexed = items.filter(item => item.indexed).length;
            if (node.kind === "product" && indexed > 1) return null;
            const values = items.map(item => item.value);
            return { value: node.kind === "sum" ? Cost.sum(values) : Cost.product(values), indexed: indexed > 0 };
        }
        const raw = unwrap(node);
        const logarithm = raw.kind === "logarithm";
        if (logarithm && raw.base != null &&
            (raw.base.kind !== "constant" || raw.base.value <= 1)) return null;
        const ratio = logarithm ? raw.argument : raw;
        if (ratio.kind !== "quotient" ||
            costExpressionKey(ratio.numerator) !== costExpressionKey(measure)) return null;
        const divisor = shifted(ratio.denominator);
        if (divisor?.base.kind !== "symbol" || divisor.base.name !== index ||
            lower.value + divisor.offset < 1 || limit.offset + divisor.offset !== 0) return null;
        found = true;
        return { value: logarithm ? Cost.constant(1) : Cost.logarithm(measure, Cost.constant(2)), indexed: true };
    }

    const result = average(term);
    return found && result ? Cost.product([measure, result.value]) : null;
}
