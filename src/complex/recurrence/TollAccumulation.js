import { CostExpressionKind } from "../algebra/CostExpression.js";
import { isCostUnit } from "../algebra/CostUnit.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import {
    multiplyOrders,
    polylogarithmicOrder,
    sumOrders,
    variableOrder
} from "../asymptotic/AsymptoticOrder.js";

/**
 * Trabajo local sumado a lo largo de los niveles de una recursión, y las raíces
 * que dan su número de llamadas.
 */

const EPSILON = 1e-8;

export function numericConstant(expression) {
    switch (expression.kind) {
        case CostExpressionKind.CONSTANT:
            return expression.value;
        case CostExpressionKind.SYMBOL:
            return isCostUnit(expression)
                ? 1
                : null;
        case CostExpressionKind.GROUP:
            return numericConstant(
                expression.expression
            );
        case CostExpressionKind.SUM: {
            const values =
                expression.terms.map(
                    numericConstant
                );

            return values.some(
                value =>
                    value == null
            )
                ? null
                : values.reduce(
                    (sum, value) =>
                        sum + value,
                    0
                );
        }
        case CostExpressionKind.DIFFERENCE: {
            const left =
                numericConstant(
                    expression.left
                );
            const right =
                numericConstant(
                    expression.right
                );

            return (
                left == null ||
                right == null
            )
                ? null
                : left - right;
        }
        case CostExpressionKind.PRODUCT: {
            const values =
                expression.factors.map(
                    numericConstant
                );

            return values.some(
                value =>
                    value == null
            )
                ? null
                : values.reduce(
                    (product, value) =>
                        product * value,
                    1
                );
        }
        case CostExpressionKind.QUOTIENT: {
            const numerator =
                numericConstant(
                    expression.numerator
                );
            const denominator =
                numericConstant(
                    expression.denominator
                );

            return (
                numerator == null ||
                denominator == null ||
                denominator === 0
            )
                ? null
                : numerator /
                    denominator;
        }
        default:
            return null;
    }
}

export function solveDivisionExponent(terms) {
    const equation =
        exponent =>
            terms.reduce(
                (sum, term) =>
                    sum +
                    term.constant *
                    Math.pow(
                        term.relation.ratio,
                        exponent
                    ),
                0
            );

    if (equation(0) <= 1) {
        return 0;
    }

    let lower = 0;
    let upper = 1;

    while (
        equation(upper) > 1 &&
        upper < 1024
    ) {
        upper *= 2;
    }

    if (upper >= 1024) {
        return null;
    }

    for (
        let iteration = 0;
        iteration < 100;
        iteration++
    ) {
        const middle =
            (lower + upper) / 2;

        if (equation(middle) > 1) {
            lower = middle;
        } else {
            upper = middle;
        }
    }

    return rounded(
        (lower + upper) / 2
    );
}

export function solvePolynomialToll(
    toll,
    characteristic
) {
    const comparable =
        polynomialLogProfile(
            toll
        );
    const critical =
        polylogarithmicOrder(
            MEASURE_NAME,
            characteristic,
            0
        );

    if (comparable == null) {
        return sumOrders([
            critical,
            toll
        ]);
    }

    if (
        comparable.polynomial <
        characteristic - EPSILON
    ) {
        return critical;
    }

    if (
        comparable.polynomial >
        characteristic + EPSILON
    ) {
        return toll;
    }

    return polylogarithmicOrder(
        MEASURE_NAME,
        characteristic,
        comparable.logarithmic + 1
    );
}

export function polynomialLogProfile(order) {
    if (
        !order.known ||
        order.terms.length !== 1
    ) {
        return null;
    }

    const [term] =
        order.terms;
    const polynomialNames =
        Object.keys(
            term.polynomial
        );
    const logarithmicNames =
        Object.keys(
            term.logarithmic
        );

    if (
        term.specialFactors.length > 0 ||
        polynomialNames.some(
            name =>
                name !== MEASURE_NAME
        ) ||
        logarithmicNames.some(
            name =>
                name !== MEASURE_NAME
        )
    ) {
        return null;
    }

    return {
        polynomial:
            term.polynomial[MEASURE_NAME] ?? 0,
        logarithmic:
            term.logarithmic[MEASURE_NAME] ?? 0
    };
}

export function accumulateToll(toll) {
    if (
        toll.terms.some(term =>
            term.specialFactors
                .length > 0
        )
    ) {
        return toll;
    }

    return multiplyOrders([
        variableOrder(MEASURE_NAME),
        toll
    ]);
}

export function solveCharacteristicBase(terms) {
    const equation =
        base =>
            terms.reduce(
                (sum, term) =>
                    sum +
                    term.constant /
                    Math.pow(
                        base,
                        term.relation.amount
                    ),
                0
            );
    let lower = 1;
    let upper = 2;

    while (
        equation(upper) > 1 &&
        upper < 1e12
    ) {
        upper *= 2;
    }

    if (upper >= 1e12) {
        return null;
    }

    for (
        let iteration = 0;
        iteration < 100;
        iteration++
    ) {
        const middle =
            (lower + upper) / 2;

        if (equation(middle) > 1) {
            lower = middle;
        } else {
            upper = middle;
        }
    }

    return (lower + upper) / 2;
}

export function combineCharacteristicAndToll(
    homogeneous,
    toll,
    base
) {
    const tollBase =
        exponentialBase(toll);

    if (
        tollBase != null &&
        approximatelyEqual(
            tollBase,
            base
        )
    ) {
        return multiplyOrders([
            variableOrder(MEASURE_NAME),
            toll
        ]);
    }

    return sumOrders([
        homogeneous,
        toll
    ]);
}

function exponentialBase(order) {
    if (
        !order.known ||
        order.terms.length !== 1 ||
        order.terms[0]
            .specialFactors
            .length !== 1
    ) {
        return null;
    }

    const [factor] =
        order.terms[0]
            .specialFactors;

    return (
        factor.type ===
            "exponential" &&
        Number.isFinite(factor.base)
    )
        ? factor.base
        : null;
}

export function rounded(value) {
    const nearestInteger =
        Math.round(value);

    if (
        approximatelyEqual(
            value,
            nearestInteger
        )
    ) {
        return nearestInteger;
    }

    return Number(
        value.toFixed(6)
    );
}

export function approximatelyEqual(
    left,
    right
) {
    return Math.abs(
        left - right
    ) < EPSILON;
}
