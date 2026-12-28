import { ComplexAnalysisError } from "../../errors/ComplexAnalysisError.js";
import {
    CostExpressionKind as Kind,
    createCostExpression as create,
    requireCostExpression as required
} from "./CostExpression.js";

/**
 * Fábrica del álgebra de costos. No simplifica automáticamente para que el
 * árbol conserve la derivación producida por el análisis.
 */
export class CostExpressionFactory {

    static constant(value) {
        if (!Number.isFinite(value)) {
            throw invalidFactoryValue("Cost constants must be finite numbers.");
        }

        return create(Kind.CONSTANT, { value });
    }

    static symbol(name) {
        requireName(name, "Cost symbol");

        return create(Kind.SYMBOL, { name });
    }

    static sum(terms = []) {
        return create(Kind.SUM, { terms: requireExpressions(terms, "sum terms") });
    }

    static summation(index, lower, upper, term, step = 1) {
        requireName(index, "Summation index");

        if (!Number.isFinite(step) || step <= 0) {
            throw invalidFactoryValue("A summation step must be a positive finite number.");
        }

        return create(Kind.SUMMATION, {
            index,
            lower: required(lower, "summation lower bound"),
            upper: required(upper, "summation upper bound"),
            term: required(term, "summation term"),
            step
        });
    }

    static difference(left, right) {
        return create(Kind.DIFFERENCE, {
            left: required(left, "difference left side"),
            right: required(right, "difference right side")
        });
    }

    static product(factors = []) {
        return create(Kind.PRODUCT, { factors: requireExpressions(factors, "product factors") });
    }

    static quotient(numerator, denominator) {
        return create(Kind.QUOTIENT, {
            numerator: required(numerator, "quotient numerator"),
            denominator: required(denominator, "quotient denominator")
        });
    }

    static group(expression) {
        return create(Kind.GROUP, { expression: required(expression) });
    }

    static power(base, exponent) {
        return create(Kind.POWER, {
            base: required(base, "power base"),
            exponent: required(exponent, "power exponent")
        });
    }

    static logarithm(argument, base = null) {
        return create(Kind.LOGARITHM, {
            argument: required(argument, "logarithm argument"),
            base: base == null ? null : required(base, "logarithm base")
        });
    }

    static factorial(argument) {
        return create(Kind.FACTORIAL, { argument: required(argument, "factorial argument") });
    }

    static call(name, args = []) {
        requireName(name, "Cost function name");

        return create(Kind.CALL, { name, args: requireExpressions(args, "cost function arguments") });
    }

    static maximum(expressions = []) {
        return create(Kind.MAXIMUM, { expressions: requireAlternatives(expressions, "maximum") });
    }

    static minimum(expressions = []) {
        return create(Kind.MINIMUM, { expressions: requireAlternatives(expressions, "minimum") });
    }

    static equation(left, right) {
        return create(Kind.EQUATION, {
            left: required(left, "equation left side"),
            right: required(right, "equation right side")
        });
    }

    static recurrence(left, right) {
        return create(Kind.RECURRENCE, {
            left: required(left, "recurrence left side"),
            right: required(right, "recurrence right side")
        });
    }

    /** `code`: el motivo en el catálogo de `unknown/`, si es uno concreto. */
    static unknown(reason = null, code = null) {
        return create(Kind.UNKNOWN, { reason, code });
    }

    static raw(value) {
        if (typeof value !== "string") {
            throw invalidFactoryValue("A raw cost expression must be a string.");
        }

        return create(Kind.RAW, { value });
    }
}

function requireExpressions(expressions, dependency) {
    if (!Array.isArray(expressions)) {
        throw invalidFactoryValue(`${dependency} must be an array.`);
    }

    expressions.forEach((expression, index) => required(expression, `${dependency}[${index}]`));

    return expressions;
}

function requireAlternatives(expressions, name) {
    if (requireExpressions(expressions, `${name} expressions`).length === 0) {
        throw invalidFactoryValue(`A ${name} requires at least one expression.`);
    }

    return expressions;
}

function requireName(name, dependency) {
    if (typeof name !== "string" || name.length === 0) {
        throw invalidFactoryValue(`${dependency} must be a non-empty string.`);
    }
}

function invalidFactoryValue(message) {
    return new ComplexAnalysisError(message, null, { code: "CLRS_INVALID_COST_EXPRESSION" });
}
