import {
    requireCostExpression,
    costExpressionKey
} from "../algebra/CostExpression.js";
import {
    canonicalizeCostExpression
} from "../algebra/CostExpressionCanonicalizer.js";
import { isComparison } from "../ir/ComparisonOperators.js";

/**
 * Restricción de camino inmutable. No pretende resolver toda la lógica del
 * programa: conserva hechos comparativos que pueden ser compartidos por los
 * analizadores sin inventar relaciones no demostradas.
 */
export function createAbstractConstraint({
    left,
    operator,
    right
}) {
    requireCostExpression(
        left,
        "abstract constraint left expression"
    );
    requireCostExpression(
        right,
        "abstract constraint right expression"
    );

    if (!isComparison(operator)) {
        throw new TypeError(
            "An abstract constraint requires a comparison operator."
        );
    }

    const normalizedLeft =
        canonicalizeCostExpression(left);
    const normalizedRight =
        canonicalizeCostExpression(right);

    return Object.freeze({
        kind: "abstract-constraint",
        left: normalizedLeft,
        operator,
        right: normalizedRight,
        key: constraintKey({
            left: normalizedLeft,
            operator,
            right: normalizedRight
        })
    });
}

export function requireAbstractConstraint(
    constraint
) {
    if (constraint?.kind !== "abstract-constraint") {
        throw new TypeError(
            "A valid abstract constraint is required."
        );
    }
}

function constraintKey({
    left,
    operator,
    right
}) {
    return [
        costExpressionKey(left),
        operator,
        costExpressionKey(right)
    ].join(":");
}
