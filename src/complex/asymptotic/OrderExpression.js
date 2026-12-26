import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { orderedNames } from "./GrowthTerm.js";

/**
 * Un orden como expresión de costo. Permite escribirlo en LaTeX o evaluarlo a partir
 * de su estructura, sin interpretar su texto.
 */
export function orderExpression(order) {
    return sumOf(order.terms.map(growthTermExpression));
}

/**
 * Los factores de un término, en el orden en que se escriben: `n^2 log n` son `n`
 * con exponente 2 y `log n` con exponente 1.
 *
 * @returns {{ expression: object, exponent: number }[]}
 */
export function growthTermFactors(term) {
    return [
        ...orderedNames(term.polynomial).map(name => ({
            expression: measureExpression(name), exponent: term.polynomial[name]
        })),
        ...orderedNames(term.logarithmic).map(name => ({
            expression: Cost.logarithm(measureExpression(name)), exponent: term.logarithmic[name]
        })),
        ...term.specialFactors.map(factor => ({
            expression: specialFactorExpression(factor), exponent: factor.count
        }))
    ];
}

function growthTermExpression(term) {
    const factors = growthTermFactors(term).map(({ expression, exponent }) =>
        exponent === 1 ? expression : Cost.power(expression, Cost.constant(exponent))
    );

    return factors.length === 1
        ? factors[0]
        : factors.length === 0 ? Cost.constant(1) : Cost.product(factors);
}

/** `r - p` es una sola medida: lo que mide un tramo. */
function measureExpression(name) {
    const ends = name.split(" - ");

    return ends.length === 2
        ? Cost.difference(Cost.symbol(ends[0]), Cost.symbol(ends[1]))
        : Cost.symbol(name);
}

function specialFactorExpression(factor) {
    switch (factor.type) {
        case "iterated-log": {
            let expression = measureExpression(factor.variable);

            for (let index = 0; index < factor.iterations; index++) {
                expression = Cost.logarithm(expression);
            }

            return expression;
        }
        case "minimum":
            return Cost.minimum(factor.alternatives.map(growthTermExpression));
        case "exponential":
            return Cost.power(Cost.constant(factor.base), factor.argument ?? orderExpression(factor.logOrder));
        case "factorial":
            return Cost.factorial(factor.argument ?? measureExpression(factor.variable));
        case "quasi-polynomial": {
            const measure = measureExpression(factor.variable);
            const logarithm = Cost.logarithm(measure, Cost.constant(factor.logBase));

            return Cost.power(measure, sumOf([
                ...(factor.logarithmicCoefficient === 0 ? [] : [factor.logarithmicCoefficient === 1
                    ? logarithm
                    : Cost.product([Cost.constant(factor.logarithmicCoefficient), logarithm])]),
                ...(factor.polynomialExponent === 0 ? [] : [Cost.constant(factor.polynomialExponent)])
            ]));
        }
        default:
            return factor.argument;
    }
}

function sumOf(terms) {
    return terms.length === 1
        ? terms[0]
        : terms.length === 0 ? Cost.constant(0) : Cost.sum(terms);
}
