import {
    getStandardLibraryDefinition,
    StandardLibrarySymbolicEffect
} from "../../standard-library/StandardLibraryCatalog.js";
import { CostExpressionKind, requireCostExpression } from "../algebra/CostExpression.js";
import {
    areCostExpressionsEquivalent,
    canonicalizeCostExpression
} from "../algebra/CostExpressionCanonicalizer.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import {
    AbstractIntegrality,
    combineAdditiveIntegrality,
    combineMultiplicativeIntegrality,
    inferIntegrality,
    mergeIntegrality,
    powerIntegrality
} from "./AbstractIntegrality.js";
import {
    absoluteInterval,
    addIntervals,
    createAbstractInterval,
    divideIntervals,
    exponentialInterval,
    extremumInterval,
    intersectIntervals,
    joinIntervals,
    logarithmicInterval,
    multiplyIntervals,
    negateBound,
    normalizeInterval,
    powerInterval,
    rootInterval,
    roundInterval,
    signOfInterval,
    subtractIntervals,
    UNKNOWN_INTERVAL
} from "./AbstractInterval.js";

/**
 * Valor abstracto compartido por iteraciones, recurrencias y futuros
 * resúmenes interprocedurales. Mantiene la expresión simbólica histórica y
 * hechos seguros que no dependen de una ejecución concreta.
 */
export function createAbstractValue({
    expression,
    interval = null,
    integral = null,
    structuralSize = null,
    exact = false
}) {
    requireCostExpression(
        expression,
        "abstract value expression"
    );

    const canonical =
        canonicalizeCostExpression(
            expression
        );
    const normalizedInterval =
        interval == null
            ? inferInterval(canonical)
            : normalizeInterval(interval);
    const normalizedIntegrality =
        integral ??
        inferIntegrality(canonical);

    return Object.freeze({
        kind: "abstract-value",
        expression: canonical,
        interval: normalizedInterval,
        sign: signOfInterval(
            normalizedInterval
        ),
        integral: normalizedIntegrality,
        structuralSize:
            normalizeStructuralSize(
                structuralSize
            ),
        exact: Boolean(exact)
    });
}

export function constantAbstractValue(value) {
    const number = Number(value);

    return createAbstractValue({
        expression: Cost.constant(number),
        interval: createAbstractInterval(
            number,
            number
        ),
        integral:
            Number.isInteger(number)
                ? AbstractIntegrality.YES
                : AbstractIntegrality.NO,
        exact: true
    });
}

export function symbolicAbstractValue(
    name,
    options = {}
) {
    return createAbstractValue({
        expression:
            options.expression ??
            Cost.symbol(name),
        interval: options.interval,
        integral: options.integral,
        structuralSize:
            options.structuralSize,
        exact: options.exact ?? true
    });
}

export function unknownAbstractValue(
    expression = Cost.unknown()
) {
    return createAbstractValue({
        expression,
        exact: false
    });
}

export function withAbstractExpression(
    value,
    expression,
    options = {}
) {
    requireAbstractValue(value);

    return createAbstractValue({
        expression,
        interval:
            options.interval ??
            value.interval,
        integral:
            options.integral ??
            value.integral,
        structuralSize:
            options.structuralSize === undefined
                ? value.structuralSize
                : options.structuralSize,
        exact:
            options.exact ??
            value.exact
    });
}

export function unaryAbstractValue(
    operator,
    operand,
    expression
) {
    requireAbstractValue(operand);

    if (operator === "+") {
        return withAbstractExpression(
            operand,
            expression
        );
    }

    if (operator !== "-") {
        return unknownAbstractValue(expression);
    }

    return createAbstractValue({
        expression,
        interval: createAbstractInterval(
            negateBound(
                operand.interval.upper
            ),
            negateBound(
                operand.interval.lower
            )
        ),
        integral: operand.integral,
        exact: operand.exact
    });
}

export function binaryAbstractValue(
    operator,
    left,
    right,
    expression
) {
    requireAbstractValue(left);
    requireAbstractValue(right);

    switch (operator) {
        case "+":
            return createAbstractValue({
                expression,
                interval: addIntervals(
                    left.interval,
                    right.interval
                ),
                integral: combineAdditiveIntegrality(
                    left.integral,
                    right.integral
                ),
                exact:
                    left.exact &&
                    right.exact
            });
        case "-":
            return createAbstractValue({
                expression,
                interval: subtractIntervals(
                    left.interval,
                    right.interval
                ),
                integral: combineAdditiveIntegrality(
                    left.integral,
                    right.integral
                ),
                exact:
                    left.exact &&
                    right.exact
            });
        case "*":
            return createAbstractValue({
                expression,
                interval: multiplyIntervals(
                    left.interval,
                    right.interval
                ),
                integral: combineMultiplicativeIntegrality(
                    left,
                    right
                ),
                exact:
                    left.exact &&
                    right.exact
            });
        case "/":
            return createAbstractValue({
                expression,
                interval: divideIntervals(
                    left.interval,
                    right.interval
                ),
                exact:
                    left.exact &&
                    right.exact
            });
        case "^":
            return createAbstractValue({
                expression,
                interval: powerInterval(
                    left.interval,
                    right.interval
                ),
                integral: powerIntegrality(
                    left,
                    right
                ),
                exact:
                    left.exact &&
                    right.exact
            });
        default:
            return unknownAbstractValue(expression);
    }
}

/**
 * Aplica el contrato simbólico de la biblioteca sin acoplar el dominio a la
 * lista concreta de funciones estándar.
 */
export function applyAbstractFunctionEffect(
    effect,
    args,
    expression
) {
    const kind = effect?.kind ?? "opaque";
    const argument =
        args[effect?.argument ?? 0] ??
        null;

    if (kind === "rounding" && argument != null) {
        return createAbstractValue({
            expression,
            interval: roundInterval(
                argument.interval,
                effect.direction
            ),
            integral: AbstractIntegrality.YES,
            exact: argument.exact
        });
    }

    if (kind === "absolute" && argument != null) {
        return createAbstractValue({
            expression,
            interval: absoluteInterval(
                argument.interval
            ),
            integral: argument.integral,
            exact: argument.exact
        });
    }

    if (kind === "size" && argument != null) {
        return createAbstractValue({
            expression,
            interval: createAbstractInterval(
                0,
                Infinity
            ),
            integral: AbstractIntegrality.YES,
            structuralSize:
                argument.expression,
            exact: argument.exact
        });
    }

    if (kind === "extremum" && args.length > 0) {
        return createAbstractValue({
            expression,
            interval: extremumInterval(
                args.map(item =>
                    item.interval
                ),
                effect.operation
            ),
            integral: mergeIntegrality(
                args.map(item =>
                    item.integral
                )
            ),
            exact: args.every(item =>
                item.exact
            )
        });
    }

    if (kind === "logarithmic" && argument != null) {
        return createAbstractValue({
            expression,
            interval: logarithmicInterval(
                argument.interval,
                effect.base
            ),
            exact: argument.exact
        });
    }

    if (kind === "root" && argument != null) {
        return createAbstractValue({
            expression,
            interval: rootInterval(
                argument.interval,
                effect.exponent
            ),
            exact: argument.exact
        });
    }

    if (kind === "exponential" && argument != null) {
        return createAbstractValue({
            expression,
            interval: exponentialInterval(
                argument.interval,
                effect.base
            ),
            exact: argument.exact
        });
    }

    if (kind === "linear" && argument != null) {
        return withAbstractExpression(
            argument,
            expression
        );
    }

    if (kind === "bounded") {
        return createAbstractValue({
            expression,
            interval: createAbstractInterval(
                -1,
                1
            )
        });
    }

    return unknownAbstractValue(expression);
}

/**
 * Indica si una expresión simbólica denota un único valor en el punto donde se
 * evalúa. Las expresiones desconocidas, las textuales y las llamadas opacas o
 * definidas por el usuario no lo hacen: su igualdad estructural no implica
 * igualdad de valores.
 *
 * @param {object} expression
 * @returns {boolean}
 */
export function denotesDefiniteValue(expression) {
    requireCostExpression(expression);

    switch (expression.kind) {
        case CostExpressionKind.UNKNOWN:
        case CostExpressionKind.RAW:
        case CostExpressionKind.RECURRENCE:
        case CostExpressionKind.EQUATION:
            return false;
        case CostExpressionKind.CALL: {
            const effect =
                getStandardLibraryDefinition(
                    expression.name
                )?.symbolicEffect.kind;

            if (
                effect == null ||
                effect ===
                    StandardLibrarySymbolicEffect
                        .OPAQUE
            ) {
                return false;
            }

            break;
        }
        default:
            break;
    }

    return Object.values(expression).every(value => {
        if (Array.isArray(value)) {
            return value.every(item =>
                item == null ||
                typeof item !== "object" ||
                typeof item.kind !== "string" ||
                denotesDefiniteValue(item)
            );
        }

        return (
            value == null ||
            typeof value !== "object" ||
            typeof value.kind !== "string" ||
            denotesDefiniteValue(value)
        );
    });
}

export function joinAbstractValues(
    values,
    fallbackExpression = Cost.unknown()
) {
    if (!Array.isArray(values) || values.length === 0) {
        return unknownAbstractValue(
            fallbackExpression
        );
    }

    for (const value of values) {
        requireAbstractValue(value);
    }

    const first = values[0];
    const equivalent = values.every(value =>
        areCostExpressionsEquivalent(
            value.expression,
            first.expression
        )
    );
    const sharedSize = sharedStructuralSize(values);

    return createAbstractValue({
        expression: equivalent
            ? first.expression
            : fallbackExpression,
        interval: values
            .map(value => value.interval)
            .reduce(joinIntervals),
        integral: mergeIntegrality(
            values.map(value => value.integral)
        ),
        structuralSize: sharedSize,
        exact:
            equivalent &&
            values.every(value => value.exact)
    });
}

export function refineAbstractValue(
    value,
    interval
) {
    requireAbstractValue(value);

    const intersection = intersectIntervals(
        value.interval,
        interval
    );

    return intersection == null
        ? null
        : createAbstractValue({
            expression: value.expression,
            interval: intersection,
            integral: value.integral,
            structuralSize: value.structuralSize,
            exact: value.exact
        });
}

export function compareAbstractValues(
    left,
    right,
    operator
) {
    requireAbstractValue(left);
    requireAbstractValue(right);

    if (
        operator === "==" ||
        operator === "!="
    ) {
        // Dos expresiones idénticas sólo prueban igualdad si denotan un valor
        // definido: dos lecturas desconocidas (`?`), dos llamadas a Aleatorio o
        // dos resultados opacos pueden ser distintos aunque se escriban igual.
        const equal =
            (
                denotesDefiniteValue(left.expression) &&
                denotesDefiniteValue(right.expression) &&
                areCostExpressionsEquivalent(
                    left.expression,
                    right.expression
                )
            ) || singletonEqual(
                left.interval,
                right.interval
            );
        const disjoint =
            intersectIntervals(
                left.interval,
                right.interval
            ) == null;

        if (operator === "==") {
            return equal
                ? true
                : disjoint
                    ? false
                    : null;
        }

        return equal
            ? false
            : disjoint
                ? true
                : null;
    }

    switch (operator) {
        case "<":
            return left.interval.upper <
                right.interval.lower
                ? true
                : left.interval.lower >=
                    right.interval.upper
                    ? false
                    : null;
        case "<=":
            return left.interval.upper <=
                right.interval.lower
                ? true
                : left.interval.lower >
                    right.interval.upper
                    ? false
                    : null;
        case ">":
            return left.interval.lower >
                right.interval.upper
                ? true
                : left.interval.upper <=
                    right.interval.lower
                    ? false
                    : null;
        case ">=":
            return left.interval.lower >=
                right.interval.upper
                ? true
                : left.interval.upper <
                    right.interval.lower
                    ? false
                    : null;
        default:
            return null;
    }
}

export function requireAbstractValue(value) {
    if (value?.kind !== "abstract-value") {
        throw new TypeError(
            "A valid abstract value is required."
        );
    }
}

function inferInterval(expression) {
    return expression.kind ===
        CostExpressionKind.CONSTANT
        ? createAbstractInterval(
            expression.value,
            expression.value
        )
        : UNKNOWN_INTERVAL;
}

function normalizeStructuralSize(structuralSize) {
    if (structuralSize == null) {
        return null;
    }

    const expression =
        structuralSize.expression ??
        structuralSize;

    requireCostExpression(
        expression,
        "structural size expression"
    );

    return Object.freeze({
        kind: "structural-size",
        expression:
            canonicalizeCostExpression(
                expression
            )
    });
}

function sharedStructuralSize(values) {
    const first = values[0].structuralSize;

    if (first == null) {
        return null;
    }

    return values.every(value =>
        value.structuralSize != null &&
        areCostExpressionsEquivalent(
            value.structuralSize.expression,
            first.expression
        )
    )
        ? first
        : null;
}

function singletonEqual(left, right) {
    return left.lower === left.upper &&
        right.lower === right.upper &&
        left.lower === right.lower;
}
