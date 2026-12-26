import {
    CostExpressionKind
} from "../algebra/CostExpression.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";

import { MAX_POWER, powerSum } from "./PowerSums.js";
import { sumRowWork } from "./RowSummation.js";
import { InternalCall } from "../algebra/InternalCall.js";

const symbolic = {
    constant: value => Cost.constant(value),
    add: (a, b) => b.kind === "constant" && b.value < 0
        ? Cost.difference(a, Cost.constant(-b.value)) : Cost.sum([a, b]),
    multiply: (a, b) => Cost.product([a, b]),
    divide: (a, b) => Cost.quotient(a, Cost.constant(b))
};

// En un rango entero de paso h se escribe i = a + h·t. El tamaño
// efectivo, no el extremo escrito en el programa, decide la suma.
export function simplifySymbolicSummation(expression, simplify) {
    const { index, step } = expression;
    let lower = simplify(expression.lower);
    const upper = simplify(expression.upper);
    const original = simplify(expression.term);
    const integral = lower.kind === CostExpressionKind.CONSTANT &&
        Number.isSafeInteger(lower.value) && Number.isSafeInteger(step);
    // Sólo un recorte del sumando completo permite adelantar el comienzo.
    // No quitar max(0, i) de una suma que también aporta para i negativo.
    if (integral && lower.value < 0 && original.kind === "maximum" &&
        original.expressions.length === 2 && original.expressions.some(isZero) &&
        original.expressions.some(item => item.kind === "symbol" && item.name === index)) {
        lower = Cost.constant(lower.value + Math.ceil(-lower.value / step) * step);
    }
    const term = integral && lower.value >= 0 ? normalizeSummand(original, index) : original;
    const normalized = Cost.summation(index, lower, upper, term, step);
    if (!integral) return normalized;

    const count = inclusiveCount(lower, upper, step);
    if (isZero(count)) return Cost.constant(0);
    const polynomial = polynomialOf(term, index);
    if (!polynomial) {
        const rows = sumRowWork(normalized, containsIndex, simplify);
        return rows ? simplify(rows) : normalized;
    }

    const startsAtOne = lower.value === 1 && step === 1 && Math.max(...polynomial.keys()) > 2;
    const translated = startsAtOne ? polynomial : translatePolynomialToZero(polynomial, lower, step);
    if (!translated) return normalized;
    const terms = [];
    for (const [degree, coefficient] of translated) {
        // Para potencias positivas añadir el término cero ahorra la
        // expansión de (t+1)^p. No hacerlo con el término independiente.
        const size = startsAtOne && degree > 0 ? Cost.sum([count, Cost.constant(1)]) : count;
        terms.push(Cost.product([coefficient, powerSum(size, degree, symbolic)]));
    }
    return simplify(Cost.sum(terms));
}

function inclusiveCount(lower, upper, step) {
    if (upper.kind === CostExpressionKind.CONSTANT) {
        return Cost.constant(Math.max(0, Math.floor((upper.value - lower.value) / step) + 1));
    }
    const span = Cost.difference(upper, lower);
    const end = step === 1 && !needsFloor(upper) ? span
        : Cost.call(InternalCall.FLOOR, [step === 1 ? span : Cost.quotient(span, Cost.constant(step))]);
    const count = end === span && isZero(lower) &&
        upper.kind === CostExpressionKind.DIFFERENCE && upper.right.kind === CostExpressionKind.CONSTANT &&
        upper.right.value === 1 ? upper.left : Cost.sum([end, Cost.constant(1)]);
    return Cost.maximum([Cost.constant(0), count]);
}

function needsFloor(node) {
    switch (node.kind) {
        case "constant": return !Number.isInteger(node.value);
        case "quotient":
        case "logarithm": return true;
        case "power": return !Number.isInteger(node.exponent.value) || node.exponent.value < 0 || needsFloor(node.base);
        case "group": return needsFloor(node.expression);
        case "sum": return node.terms.some(needsFloor);
        case "difference": return needsFloor(node.left) || needsFloor(node.right);
        case "product": return node.factors.some(needsFloor);
        case "maximum":
        case "minimum": return node.expressions.some(needsFloor);
        default: return false;
    }
}

function translatePolynomialToZero(polynomial, lower, step) {
    const translated = new Map();
    for (const [degree, coefficient] of polynomial) {
        let choose = 1;
        for (let k = 0; k <= degree; k++) {
            if (k === degree || !isZero(lower)) {
                const scale = choose * step ** k * lower.value ** (degree - k);
                if (!Number.isSafeInteger(scale)) return null;
                const term = scale === 1 ? coefficient : Cost.product([coefficient, Cost.constant(scale)]);
                translated.set(k, translated.has(k) ? Cost.sum([translated.get(k), term]) : term);
            }
            choose = choose * (degree - k) / (k + 1);
        }
    }
    return translated;
}

function polynomialOf(expression, index) {
    if (!containsIndex(expression, index)) {
        return new Map([[0, expression]]);
    }

    if (
        expression.kind ===
        CostExpressionKind.SYMBOL
    ) {
        return expression.name === index
            ? new Map([[1, Cost.constant(1)]])
            : new Map([[0, expression]]);
    }

    switch (expression.kind) {
        case CostExpressionKind.GROUP:
            return polynomialOf(
                expression.expression,
                index
            );
        case CostExpressionKind.SUM:
            return expression.terms.reduce(
                (result, term) => addPolynomials(
                    result,
                    polynomialOf(term, index)
                ),
                new Map()
            );
        case CostExpressionKind.DIFFERENCE:
            return addPolynomials(
                polynomialOf(expression.left, index),
                scalePolynomial(
                    polynomialOf(
                        expression.right,
                        index
                    ),
                    Cost.constant(-1)
                )
            );
        case CostExpressionKind.PRODUCT:
            return expression.factors.reduce(
                (result, factor) => multiplyPolynomials(
                    result,
                    polynomialOf(factor, index)
                ),
                new Map([[0, Cost.constant(1)]])
            );
        case CostExpressionKind.QUOTIENT:
            return containsIndex(
                expression.denominator,
                index
            )
                ? null
                : scalePolynomial(
                    polynomialOf(
                        expression.numerator,
                        index
                    ),
                    Cost.quotient(
                        Cost.constant(1),
                        expression.denominator
                    )
                );
        case CostExpressionKind.POWER:
            return powerPolynomial(
                expression,
                index
            );
        default:
            return null;
    }
}

function powerPolynomial(expression, index) {
    if (
        expression.exponent.kind !==
            CostExpressionKind.CONSTANT ||
        !Number.isInteger(
            expression.exponent.value
        ) ||
        expression.exponent.value < 0 ||
        expression.exponent.value >
            MAX_POWER
    ) {
        return null;
    }

    let result = new Map([
        [0, Cost.constant(1)]
    ]);
    const base = polynomialOf(
        expression.base,
        index
    );

    for (
        let power = 0;
        power < expression.exponent.value;
        power++
    ) {
        result = multiplyPolynomials(
            result,
            base
        );
    }

    return result;
}

function addPolynomials(left, right) {
    if (left == null || right == null) {
        return null;
    }

    const result = new Map(left);

    for (const [degree, coefficient] of right) {
        result.set(
            degree,
            result.has(degree)
                ? Cost.sum([
                    result.get(degree),
                    coefficient
                ])
                : coefficient
        );
    }

    return result;
}

function scalePolynomial(polynomial, scalar) {
    if (polynomial == null) {
        return null;
    }

    return new Map(
        [...polynomial.entries()].map(
            ([degree, coefficient]) => [
                degree,
                Cost.product([
                    scalar,
                    coefficient
                ])
            ]
        )
    );
}

function multiplyPolynomials(left, right) {
    if (left == null || right == null) {
        return null;
    }

    const result = new Map();

    for (const [leftDegree, leftCoefficient] of left) {
        for (const [rightDegree, rightCoefficient] of right) {
            const degree = leftDegree + rightDegree;

            if (degree > MAX_POWER) {
                return null;
            }

            const coefficient = Cost.product([
                leftCoefficient,
                rightCoefficient
            ]);

            result.set(
                degree,
                result.has(degree)
                    ? Cost.sum([
                        result.get(degree),
                        coefficient
                    ])
                    : coefficient
            );
        }
    }

    return result;
}

function normalizeSummand(expression, index) {
    if (
        expression.kind ===
        CostExpressionKind.MAXIMUM
    ) {
        const values = expression.expressions.map(value =>
            normalizeSummand(value, index)
        );
        const zero = values.find(value => isZero(value));
        const nonNegative = values.find(value =>
            value !== zero &&
            isNonNegativeIndexExpression(value, index)
        );

        return zero != null &&
            nonNegative != null &&
            values.length === 2
            ? nonNegative
            : Cost.maximum(values);
    }

    switch (expression.kind) {
        case CostExpressionKind.SUM:
            return Cost.sum(
                expression.terms.map(value =>
                    normalizeSummand(value, index)
                )
            );
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(
                normalizeSummand(
                    expression.left,
                    index
                ),
                normalizeSummand(
                    expression.right,
                    index
                )
            );
        case CostExpressionKind.PRODUCT:
            return Cost.product(
                expression.factors.map(value =>
                    normalizeSummand(value, index)
                )
            );
        case CostExpressionKind.QUOTIENT:
            return Cost.quotient(
                normalizeSummand(
                    expression.numerator,
                    index
                ),
                normalizeSummand(
                    expression.denominator,
                    index
                )
            );
        case CostExpressionKind.GROUP:
            return Cost.group(
                normalizeSummand(
                    expression.expression,
                    index
                )
            );
        case CostExpressionKind.POWER:
            return Cost.power(
                normalizeSummand(
                    expression.base,
                    index
                ),
                normalizeSummand(
                    expression.exponent,
                    index
                )
            );
        default:
            return expression;
    }
}

function isNonNegativeIndexExpression(expression, index) {
    const polynomial = polynomialOf(expression, index);

    if (
        polynomial == null ||
        polynomial.size > 2 ||
        [...polynomial.keys()].some(degree => degree > 1)
    ) {
        return false;
    }

    const indexCoefficient = polynomial.get(1);
    const constant = polynomial.get(0) ??
        Cost.constant(0);

    return indexCoefficient?.kind ===
        CostExpressionKind.CONSTANT &&
        indexCoefficient.value === 1 &&
        constant.kind ===
            CostExpressionKind.CONSTANT &&
        constant.value >= 0;
}

function containsIndex(expression, index) {
    if (
        expression.kind ===
        CostExpressionKind.SYMBOL
    ) {
        return expression.name === index;
    }

    if (
        expression == null ||
        typeof expression !== "object"
    ) {
        return false;
    }

    return Object.entries(expression)
        .some(([key, value]) => {
            if (key === "kind" || key === "index") {
                return false;
            }

            return Array.isArray(value)
                ? value.some(item =>
                    containsIndex(item, index)
                )
                : value != null &&
                    typeof value === "object" &&
                    containsIndex(value, index);
        });
}

function isZero(expression) {
    return expression.kind ===
        CostExpressionKind.CONSTANT &&
        expression.value === 0;
}
