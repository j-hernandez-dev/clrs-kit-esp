import { CostExpressionKind as Kind } from "../algebra/CostExpression.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { InternalCall } from "../algebra/InternalCall.js";
import { growthTermFactors } from "../asymptotic/OrderExpression.js";
import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

/** Tamaños de entrada que muestra la gráfica: de 0 a éste. */
const LARGEST_SIZE = 10;
const LARGEST_TIME = 1e12;

/**
 * Curva de un orden para la gráfica del informe: `samples[t]` es su valor con
 * entradas de tamaño `t`, y `rank`, de 0 (constante) a 10 (factorial), decide el
 * color. Con varias medidas crecen todas a la vez, así que `Θ(n m)` se dibuja como
 * `n²`. Una que sólo divide, como el paso de `Θ(n k^-1 + 1)`, se deja fija.
 *
 * @returns {{ rank: number, samples: readonly number[] }|null} `null` si no hay curva
 *   que dibujar.
 */
export function orderGrowth(order) {
    if (order?.known !== true) {
        return null;
    }

    const growing = growingMeasures(order);
    const samples = Array.from({ length: LARGEST_SIZE + 1 }, (_, size) => {
        const measure = name => growing.has(name) ? size : 1;
        const time = order.terms.reduce((total, term) => total + growthTermFactors(term).reduce(
            (product, { expression, exponent }) => product * power(evaluate(expression, measure), exponent), 1
        ), 0);

        return Math.min(LARGEST_TIME, Math.max(0, time));
    });

    if (samples.some(Number.isNaN)) {
        return null;
    }

    // `2^(5 - n)` lleva una exponencial, pero baja.
    const isDecreasing = samples.at(-1) < Math.max(...samples);
    const rank = isDecreasing
        ? RANK.CONSTANT
        : Math.max(...order.terms.map(term => rankOf(term, growing)));

    return Object.freeze({ rank, samples: Object.freeze(samples) });
}

/** Las medidas del orden, salvo las que sólo dividen a otra que sí crece. */
function growingMeasures(order) {
    const growing = new Set();
    const dividing = new Set();

    for (const term of order.terms) {
        for (const { expression, exponent } of growthTermFactors(term)) {
            for (const name of expressionSymbols(expression)) {
                (exponent > 0 ? growing : dividing).add(name);
            }
        }
    }

    return growing.size === 0 ? dividing : growing;
}

const FUNCTIONS = Object.freeze({
    [S.LENGTH]: value => value,
    [S.ABSOLUTE]: Math.abs,
    [S.FLOOR]: Math.floor,
    [S.CEILING]: Math.ceil,
    [S.TRUNCATE]: Math.trunc,
    [S.ROUND]: Math.round,
    [S.SQUARE_ROOT]: value => Math.sqrt(Math.max(value, 0)),
    [S.CUBE_ROOT]: Math.cbrt,
    [S.EXPONENTIAL]: Math.exp,
    [S.NATURAL_LOG]: value => Math.log(Math.max(value, 1)),
    [S.LOG2]: value => Math.log2(Math.max(value, 1)),
    [S.LOG10]: value => Math.log10(Math.max(value, 1)),
    [S.MINIMUM]: Math.min,
    [S.MAXIMUM]: Math.max,
    [InternalCall.FLOOR]: Math.floor,
    [InternalCall.CEILING]: Math.ceil
});

/** Valor de la expresión, o `NaN` si contiene algo que no se sabe calcular. */
function evaluate(expression, measure) {
    const value = part => evaluate(part, measure);

    switch (expression.kind) {
        case Kind.CONSTANT:
            return expression.value;
        case Kind.SYMBOL:
            return measure(expression.name);
        case Kind.SUM:
            return expression.terms.reduce((total, term) => total + value(term), 0);
        case Kind.DIFFERENCE:
            // `r - p` mide un tramo: crece como cualquier otra medida.
            return expression.left.kind === Kind.SYMBOL && expression.right.kind === Kind.SYMBOL
                ? value(expression.left)
                : value(expression.left) - value(expression.right);
        case Kind.PRODUCT:
            return expression.factors.reduce((total, factor) => total * value(factor), 1);
        case Kind.QUOTIENT:
            return value(expression.numerator) * power(value(expression.denominator), -1);
        case Kind.GROUP:
            return value(expression.expression);
        case Kind.POWER:
            return power(value(expression.base), value(expression.exponent));
        case Kind.LOGARITHM:
            return Math.log2(Math.max(value(expression.argument), 1)) /
                (expression.base == null ? 1 : Math.log2(value(expression.base)));
        case Kind.FACTORIAL:
            return factorial(value(expression.argument));
        case Kind.MAXIMUM:
            return Math.max(...expression.expressions.map(value));
        case Kind.MINIMUM:
            return Math.min(...expression.expressions.map(value));
        case Kind.CALL:
            return Object.hasOwn(FUNCTIONS, expression.name)
                ? FUNCTIONS[expression.name](...expression.args.map(value))
                : NaN;
        default:
            return NaN;
    }
}

/** Dividir entre una entrada vacía no tiene valor: se toma el de tamaño 1. */
function power(base, exponent) {
    return (exponent < 0 && Math.abs(base) < 1 ? 1 : base) ** exponent;
}

/** Entre dos enteros se une con una curva: el argumento puede ser `n / 2`. */
function factorial(value) {
    const whole = Math.floor(Math.max(value, 0));
    let product = 1;

    for (let factor = 2; factor <= whole; factor += 1) {
        product *= factor;
    }

    return product * (whole + 1) ** (Math.max(value, 0) - whole);
}

const RANK = Object.freeze({
    CONSTANT: 0, ITERATED: 1, LOGARITHMIC: 2, SUBLINEAR: 3, LINEAR: 4, LINEARITHMIC: 5, POLYNOMIAL: 7,
    QUASI_POLYNOMIAL: 8, EXPONENTIAL: 9, FACTORIAL: 10
});
const SPECIAL_RANKS = Object.freeze({
    factorial: RANK.FACTORIAL,
    exponential: RANK.EXPONENTIAL,
    "quasi-polynomial": RANK.QUASI_POLYNOMIAL,
    // `n^n` crece todavía más que `n!`.
    "generic-power": RANK.FACTORIAL
});

function rankOf(term, growing) {
    const special = Math.max(0, ...term.specialFactors
        .filter(({ count }) => count > 0)
        .map(({ type }) => SPECIAL_RANKS[type] ?? 0));

    if (special > 0) {
        return special;
    }

    const { degree, logarithms, iterated } = degreesOf(term, growing);

    if (degree >= 1) {
        return degree > 1
            ? Math.min(RANK.POLYNOMIAL, RANK.LINEAR + degree)
            : logarithms > 0 ? RANK.LINEARITHMIC : RANK.LINEAR;
    }

    if (degree > 0) {
        return RANK.SUBLINEAR;
    }

    return logarithms > 0
        ? RANK.LOGARITHMIC
        : iterated > 0 ? RANK.ITERATED : RANK.CONSTANT;
}

/** Grado de un término cuando todas las medidas crecen a la vez. */
function degreesOf(term, growing) {
    const isGrowing = name => name.split(" - ").some(end => growing.has(end));
    const total = powers => Object.entries(powers)
        .reduce((sum, [name, exponent]) => sum + (isGrowing(name) ? exponent : 0), 0);
    const degrees = { degree: total(term.polynomial), logarithms: total(term.logarithmic), iterated: 0 };

    for (const factor of term.specialFactors) {
        if (factor.type === "iterated-log") {
            degrees.iterated += factor.count;
        } else if (factor.type === "minimum") {
            degrees.degree += factor.count * Math.min(...factor.alternatives.map(item => degreesOf(item, growing).degree));
        }
    }

    return degrees;
}
