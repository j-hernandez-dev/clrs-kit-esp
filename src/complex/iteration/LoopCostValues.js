import { CostExpressionKind } from "../algebra/CostExpression.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";

export function numericValue(expression) {
    const simplified =
        simplifyCostExpression(
            expression
        );

    return (
        simplified.kind ===
            CostExpressionKind.CONSTANT
            ? simplified.value
            : null
    );
}

export function containsUnknown(expression) {
    if (
        expression.kind ===
        CostExpressionKind.UNKNOWN
    ) {
        return true;
    }

    for (
        const value
        of Object.values(expression)
    ) {
        if (
            Array.isArray(value) &&
            value.some(item =>
                item != null &&
                typeof item === "object" &&
                containsUnknown(item)
            )
        ) {
            return true;
        }

        if (
            value != null &&
            typeof value === "object" &&
            typeof value.kind === "string" &&
            containsUnknown(value)
        ) {
            return true;
        }
    }

    return false;
}
