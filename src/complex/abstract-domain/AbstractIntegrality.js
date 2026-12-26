import { CostExpressionKind } from "../algebra/CostExpression.js";

/** Si un valor es entero: seguro que sí, seguro que no, o no se sabe. */

export const AbstractIntegrality =
    Object.freeze({
        YES: "yes",
        NO: "no",
        UNKNOWN: "unknown"
    });

export function inferIntegrality(expression) {
    return expression.kind ===
        CostExpressionKind.CONSTANT
        ? Number.isInteger(expression.value)
            ? AbstractIntegrality.YES
            : AbstractIntegrality.NO
        : AbstractIntegrality.UNKNOWN;
}

export function combineAdditiveIntegrality(left, right) {
    return left === AbstractIntegrality.YES &&
        right === AbstractIntegrality.YES
        ? AbstractIntegrality.YES
        : left === AbstractIntegrality.NO &&
            right === AbstractIntegrality.NO
            ? AbstractIntegrality.UNKNOWN
            : AbstractIntegrality.UNKNOWN;
}

export function combineMultiplicativeIntegrality(left, right) {
    if (
        left.integral === AbstractIntegrality.YES &&
        right.integral === AbstractIntegrality.YES
    ) {
        return AbstractIntegrality.YES;
    }

    if (
        left.interval.lower === 0 &&
        left.interval.upper === 0 ||
        right.interval.lower === 0 &&
        right.interval.upper === 0
    ) {
        return AbstractIntegrality.YES;
    }

    return AbstractIntegrality.UNKNOWN;
}

export function powerIntegrality(left, right) {
    return left.integral === AbstractIntegrality.YES &&
        right.interval.lower === right.interval.upper &&
        Number.isInteger(right.interval.lower) &&
        right.interval.lower >= 0
        ? AbstractIntegrality.YES
        : AbstractIntegrality.UNKNOWN;
}

export function mergeIntegrality(values) {
    return values.length > 0 &&
        values.every(value =>
            value === AbstractIntegrality.YES
        )
        ? AbstractIntegrality.YES
        : values.length > 0 &&
            values.every(value =>
                value === AbstractIntegrality.NO
            )
            ? AbstractIntegrality.NO
            : AbstractIntegrality.UNKNOWN;
}
