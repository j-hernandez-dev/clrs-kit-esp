import {
    CostExpressionKind,
    requireCostExpression
} from "../algebra/CostExpression.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import {
    canonicalizeCostExpression
} from "../algebra/CostExpressionCanonicalizer.js";
import {
    instantiateCostParameters
} from "../algebra/CostExpressionSubstitution.js";
import { mentionsCall } from "../algebra/CostExpressionSymbols.js";

export const FunctionCostScenario =
    Object.freeze({
        BEST: "best",
        WORST: "worst",
        // Cota inferior demostrada del costo de cualquier ejecución.
        LOWER: "lower"
    });

export function createFunctionCostSummary({
    name,
    parameters = [],
    best,
    worst,
    lower = null,
    measure = null,
    location = null
}) {
    if (
        typeof name !== "string" ||
        name.length === 0
    ) {
        throw new TypeError(
            "A function cost summary requires a non-empty cost name."
        );
    }

    requireCostExpression(
        best,
        "best function cost"
    );
    requireCostExpression(
        worst,
        "worst function cost"
    );

    const normalizedParameters =
        parameters.map(String);
    const canonicalBest =
        canonicalizeCostExpression(
            best.kind ===
                CostExpressionKind.RECURRENCE
                ? Cost.equation(
                    best.left,
                    best.right
                )
                : best
        );
    const canonicalWorst =
        canonicalizeCostExpression(worst);
    const canonicalLower =
        lower == null
            ? null
            : canonicalizeCostExpression(lower);

    return Object.freeze({
        kind: "function-cost-summary",
        name,
        parameters:
            Object.freeze([
                ...normalizedParameters
            ]),
        best: canonicalBest,
        worst: canonicalWorst,
        lower: canonicalLower,
        directRecursion:
            Object.freeze({
                best:
                    mentionsCall(
                        functionBody(
                            canonicalBest
                        ),
                        name
                    ),
                worst:
                    mentionsCall(
                        functionBody(
                            canonicalWorst
                        ),
                        name
                    )
            }),
        measure,
        location:
            location == null
                ? null
                : Object.freeze({
                    ...location
                })
    });
}

export function instantiateFunctionCostSummary(
    summary,
    args,
    scenario =
        FunctionCostScenario.WORST,
    options = {}
) {
    if (
        summary?.kind !==
        "function-cost-summary"
    ) {
        throw new TypeError(
            "A valid function cost summary is required."
        );
    }

    if (
        !Object.values(FunctionCostScenario)
            .includes(scenario)
    ) {
        throw new TypeError(
            `Unknown function cost scenario: ${scenario}.`
        );
    }

    const instantiation =
        instantiateCostParameters(
            summary[scenario] ??
                summary.best,
            summary.parameters,
            args,
            options
        );

    return Object.freeze({
        ...instantiation,
        kind:
            "function-cost-instantiation",
        summary,
        scenario
    });
}

function functionBody(expression) {
    return (
        expression.kind ===
            CostExpressionKind.EQUATION ||
        expression.kind ===
            CostExpressionKind.RECURRENCE
    )
        ? expression.right
        : expression;
}

