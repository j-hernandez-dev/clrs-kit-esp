import { CostExpressionKind, requireCostExpression } from "../algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import {
    applyAbstractFunctionEffect,
    binaryAbstractValue,
    constantAbstractValue,
    requireAbstractValue,
    symbolicAbstractValue,
    unknownAbstractValue,
    withAbstractExpression
} from "./AbstractValue.js";

/** Valor abstracto de una expresión de costo a partir de los de sus símbolos. */

/**
 * Evalúa una expresión algebraica ya construida dentro del dominio
 * abstracto. Es el puente deliberadamente pequeño entre un resumen de
 * función y los argumentos concretos de una llamada: no interpreta AST ni
 * ejecuta código de usuario.
 *
 * `resolveCall` puede devolver un valor abstracto para una llamada conocida
 * (por ejemplo, una función propia resumida). Devolver `null` conserva un
 * resultado opaco y evita convertir una hipótesis en un hecho probado.
 */
export function evaluateAbstractCostExpression(
    expression,
    options = {}
) {
    requireCostExpression(
        expression,
        "abstract expression"
    );

    const symbols = normalizeAbstractSymbols(
        options.symbols
    );
    const resolveCall =
        typeof options.resolveCall === "function"
            ? options.resolveCall
            : null;

    const evaluate = current => {
        switch (current.kind) {
            case CostExpressionKind.CONSTANT:
                return constantAbstractValue(
                    current.value
                );
            case CostExpressionKind.SYMBOL:
                return symbols.get(current.name) ??
                    symbolicAbstractValue(
                        current.name
                    );
            case CostExpressionKind.GROUP: {
                const value = evaluate(
                    current.expression
                );

                return withAbstractExpression(
                    value,
                    Cost.group(value.expression)
                );
            }
            case CostExpressionKind.SUM:
                return current.terms.reduce(
                    (left, term) => {
                        const right = evaluate(term);

                        return binaryAbstractValue(
                            "+",
                            left,
                            right,
                            Cost.sum([
                                left.expression,
                                right.expression
                            ])
                        );
                    },
                    constantAbstractValue(0)
                );
            case CostExpressionKind.DIFFERENCE:
                return evaluateBinary(
                    "-",
                    current.left,
                    current.right
                );
            case CostExpressionKind.PRODUCT:
                return current.factors.reduce(
                    (left, factor) => {
                        const right = evaluate(factor);

                        return binaryAbstractValue(
                            "*",
                            left,
                            right,
                            Cost.product([
                                left.expression,
                                right.expression
                            ])
                        );
                    },
                    constantAbstractValue(1)
                );
            case CostExpressionKind.QUOTIENT:
                return evaluateBinary(
                    "/",
                    current.numerator,
                    current.denominator
                );
            case CostExpressionKind.POWER:
                return evaluateBinary(
                    "^",
                    current.base,
                    current.exponent
                );
            case CostExpressionKind.LOGARITHM: {
                const argument = evaluate(
                    current.argument
                );
                const base = current.base == null
                    ? null
                    : evaluate(current.base);

                return applyAbstractFunctionEffect(
                    {
                        kind: "logarithmic",
                        base: constantCostValue(
                            base?.expression,
                            Math.E
                        )
                    },
                    [argument],
                    Cost.logarithm(
                        argument.expression,
                        base == null
                            ? null
                            : base.expression
                    )
                );
            }
            case CostExpressionKind.MINIMUM:
            case CostExpressionKind.MAXIMUM: {
                const values = current.expressions.map(
                    evaluate
                );

                return applyAbstractFunctionEffect(
                    {
                        kind: "extremum",
                        operation:
                            current.kind ===
                            CostExpressionKind.MINIMUM
                                ? "minimum"
                                : "maximum"
                    },
                    values,
                    current.kind ===
                    CostExpressionKind.MINIMUM
                        ? Cost.minimum(
                            values.map(value =>
                                value.expression
                            )
                        )
                        : Cost.maximum(
                            values.map(value =>
                                value.expression
                            )
                        )
                );
            }
            case CostExpressionKind.CALL: {
                const args = current.args.map(evaluate);
                const instantiated = Cost.call(
                    current.name,
                    args.map(argument =>
                        argument.expression
                    )
                );
                const resolved = resolveCall?.(
                    current.name,
                    args,
                    instantiated
                );

                if (resolved != null) {
                    requireAbstractValue(resolved);
                    return resolved;
                }

                return unknownAbstractValue(instantiated);
            }
            default:
                return unknownAbstractValue(current);
        }
    };

    const evaluateBinary = (
        operator,
        leftExpression,
        rightExpression,
    ) => {
        const left = evaluate(leftExpression);
        const right = evaluate(rightExpression);

        return binaryAbstractValue(
            operator,
            left,
            right,
            abstractBinaryExpression(
                operator,
                left.expression,
                right.expression
            )
        );
    };

    return evaluate(expression);
}

function normalizeAbstractSymbols(symbols) {
    if (symbols == null) {
        return new Map();
    }

    const entries = symbols instanceof Map
        ? [...symbols.entries()]
        : Array.isArray(symbols)
            ? symbols
            : Object.entries(symbols);
    const normalized = new Map();

    for (const [name, value] of entries) {
        requireAbstractValue(value);
        normalized.set(String(name), value);
    }

    return normalized;
}

function constantCostValue(expression, fallback) {
    return expression?.kind ===
        CostExpressionKind.CONSTANT
        ? expression.value
        : fallback;
}

function abstractBinaryExpression(
    operator,
    left,
    right
) {
    switch (operator) {
        case "+":
            return Cost.sum([left, right]);
        case "-":
            return Cost.difference(left, right);
        case "*":
            return Cost.product([left, right]);
        case "/":
            return Cost.quotient(left, right);
        case "^":
            return Cost.power(left, right);
        default:
            return Cost.unknown();
    }
}
