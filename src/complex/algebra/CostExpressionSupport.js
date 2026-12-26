import { isCostExpression } from "./CostExpression.js";
import { CostExpressionFactory as Cost } from "./CostExpressionFactory.js";
import { formatCostExpression } from "./CostExpressionFormatter.js";
import { simplifyCostExpression } from "./CostExpressionSimplifier.js";

/**
 * Conserva `expression` como contrato textual y adjunta el modelo como metadatos no
 * enumerables, para no alterar el JSON ni a quien lo lee.
 */
export function attachCostExpression(target, expression) {
    const costExpression = isCostExpression(expression)
        ? expression
        : Cost.raw(String(expression));

    target.expression = formatCostExpression(costExpression);
    Object.defineProperties(target, {
        costExpression: { value: costExpression },
        simplifiedCostExpression: { value: simplifyCostExpression(costExpression) }
    });

    return target;
}
