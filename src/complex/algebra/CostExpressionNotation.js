import { CostExpressionKind as Kind } from "./CostExpression.js";
import { CostExpressionFactory as Cost } from "./CostExpressionFactory.js";

/**
 * Lo que tienen en común el texto de un costo y su fórmula en LaTeX: el signo de
 * cada término y los decimales de un número. No simplifica: la fórmula conserva la
 * estructura que produjo el análisis.
 */

/**
 * Términos de una suma o de una resta con su signo: `a + -3b` se escribe `a - 3b`, y
 * `-i + n`, `n - i`.
 *
 * @returns {{ negative: boolean, expression: object }[]}
 */
export function signedTerms(expression) {
    const terms = flatTerms(expression);
    const first = terms.findIndex(({ negative }) => !negative);

    return first > 0
        ? [terms[first], ...terms.slice(0, first), ...terms.slice(first + 1)]
        : terms;
}

function flatTerms(expression) {
    switch (expression.kind) {
        case Kind.SUM:
            return expression.terms.flatMap(flatTerms);
        case Kind.DIFFERENCE: {
            const right = withSign(expression.right);

            return [...flatTerms(expression.left), { ...right, negative: !right.negative }];
        }
        default:
            return [withSign(expression)];
    }
}

/** Una expresión que se escribe con un signo menos delante, sin él y con la marca. */
export function withSign(expression) {
    const opposite = oppositeOfNegative(expression);

    return opposite == null
        ? { negative: false, expression }
        : { negative: true, expression: opposite };
}

function oppositeOfNegative(expression) {
    switch (expression.kind) {
        case Kind.CONSTANT:
            return expression.value < 0 ? Cost.constant(-expression.value) : null;
        case Kind.QUOTIENT: {
            const numerator = oppositeOfNegative(expression.numerator);

            return numerator && Cost.quotient(numerator, expression.denominator);
        }
        case Kind.PRODUCT: {
            const { factors } = expression;
            const index = factors.findIndex(factor => oppositeOfNegative(factor) != null);

            if (index < 0) {
                return null;
            }

            const opposite = oppositeOfNegative(factors[index]);
            // `-1 · n` se escribe `-n`.
            const isUnit = opposite.kind === Kind.CONSTANT && opposite.value === 1 && factors.length > 1;
            const rest = [...factors.slice(0, index), ...(isUnit ? [] : [opposite]), ...factors.slice(index + 1)];

            return rest.length === 1 ? rest[0] : Cost.product(rest);
        }
        default:
            return null;
    }
}

/** Cifras de un número calculado: las demás sólo son el error del cálculo. */
const SIGNIFICANT_DIGITS = 7;
/** Un número que se escribe con menos caracteres se muestra completo. */
const SHORT_NUMBER = 10;
const FRACTION_DENOMINATORS = Object.freeze([3, 6, 7, 9, 11, 12]);

export function displayNumber(value) {
    const text = String(value);

    return text.length < SHORT_NUMBER || Number.isInteger(value)
        ? text
        : String(Number(value.toPrecision(SIGNIFICANT_DIGITS)));
}

/** Un exponente con infinitos decimales se escribe como fracción: `n^(1/3)`. */
export function displayExponent(value) {
    if (String(value).length < SHORT_NUMBER) {
        return displayNumber(value);
    }

    const denominator = FRACTION_DENOMINATORS.find(candidate =>
        Math.abs(value * candidate - Math.round(value * candidate)) < 1e-9
    );

    return denominator == null
        ? displayNumber(value)
        : `${Math.round(value * denominator)}/${denominator}`;
}
