import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { canonicalCostExpressionKey } from "../algebra/CostExpressionCanonicalizer.js";
import { variableOrder } from "./AsymptoticOrder.js";
import { affineMatchesMeasure } from "../recurrence/AffineExpression.js";

function contextSemanticKey({
    scenario,
    functionName,
    bounds,
    measure
}) {
    const normalizedBounds = [
        ...(bounds?.entries?.() ?? [])
    ]
        .map(([name, expression]) => [
            name,
            canonicalCostExpressionKey(
                expression
            )
        ])
        .sort(([left], [right]) =>
            left.localeCompare(right)
        );

    return canonicalCostExpressionKey(
        Cost.call(
            `CONTEXT:${scenario}:${functionName ?? "GLOBAL"}`,
            normalizedBounds.map(
                ([name, key]) =>
                    Cost.call(name, [
                        Cost.symbol(key)
                    ])
            )
        )
    ) + `|measure:${JSON.stringify(
        measure?.affine ?? null
    )}`;
}

export function createContext({
    bounds,
    resolveFunction,
    functionName = null,
    functionLocation = null,
    provenanceId = null,
    measure = null,
    sizeNormalizer = null,
    allowedSymbols = null,
    relationalContext = null,
    scenario,
    state
}) {
    const context = {
        id: ++state.nextContextId,
        semanticKey:
            contextSemanticKey({
                scenario,
                functionName,
                bounds,
                measure
            }),
        scenario,
        functionName,
        functionLocation,
        provenanceId,
        allowedSymbols,
        relationalContext,
        resolveAbstract:
            expression =>
                relationalContext
                    ?.resolveAbstract(
                        expression
                    ) ?? null,
        resolveExpression:
            expression =>
                measure != null &&
                affineMatchesMeasure(
                    expression,
                    measure
                )
                    ? variableOrder("n")
                    : null,
        resolveSymbol:
            name =>
                bounds.get(name) ??
                null,
        resolveSize:
            expression =>
                sizeNormalizer
                    ?.resolveOrRegister(
                        expression
                    ) ??
                null
    };

    context.resolveCall =
        (name, args = [], expression = null) =>
            resolveFunction(
                name,
                args,
                context,
                scenario,
                expression
            );

    return context;
}
