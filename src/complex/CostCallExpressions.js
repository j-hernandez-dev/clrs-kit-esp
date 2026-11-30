import { costSubstitution } from "./LibrarySubstitution.js";
import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { attachRecurrenceCallMetadata } from "./recurrence/RecurrenceCallMetadata.js";
import { NodeTypes } from "../ast/core/NodeTypes.js";

export function buildCallCostExpression(statement, context) {
    const guiCost = context.guiCostAnalysis?.get(statement);
    if (guiCost) { return guiCost.expression; }
    const functionName =
        statement.identifier.name;
    const libraryCost =
        // GUI se sustituye sólo si la resolución semántica la reconoció.
        // Una función de usuario homónima conserva su propia función de costo.
        context.guiCostAnalysis?.isGuiName(functionName)
            ? null : costSubstitution(functionName);

    if (libraryCost !== null) {
        return libraryCost;
    }

    const recurrenceMetadata =
        context.recurrenceInputAnalysis
            ?.getCall(statement) ??
        null;
    const expression =
        Cost.call(
            "T" + functionName,
            buildCallArguments(
            context,
                statement,
                recurrenceMetadata
            )
        );

    if (recurrenceMetadata != null) {
        attachRecurrenceCallMetadata(
            expression,
            recurrenceMetadata
        );
    }

    return expression;
}

function buildCallArguments(
    context,
    statement,
    recurrenceMetadata
) {
    const argumentsList =
        statement.arguments ?? [];
    const resolvedArguments =
        recurrenceMetadata
            ?.arguments;

    if (
        Array.isArray(
            resolvedArguments
        ) &&
        resolvedArguments.length ===
            argumentsList.length
    ) {
        return resolvedArguments.map((argument, index) =>
            context.guiCostAnalysis?.argumentValue?.(statement, index, argument) ?? argument);
    }

    return argumentsList.map(
        (argument, index) => {
            const resolved = context.callArgumentResolver.resolve(argument);
            return context.guiCostAnalysis?.argumentValue?.(statement, index, resolved) ?? resolved;
        }
    );
}

export function collectCallCostExpressions(statement, context) {
    const expressions = [];

    if (
        !statement ||
        typeof statement !== "object"
    ) {
        return expressions;
    }

    if (
        statement.type ===
        NodeTypes.FUNCTION_CALL
    ) {
        expressions.push(
            buildCallCostExpression(statement, context)
        );
    }

    for (
        const value
        of Object.values(statement)
    ) {
        expressions.push(
            ...collectCallCostExpressions(value, context)
        );
    }

    return expressions;
}
