import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";

// Preserva el JSON histórico: las pruebas, cotas y resúmenes son metadatos no enumerables.
function attachMetadata(target, key, value) {
    if (!Object.hasOwn(target, key)) {
        Object.defineProperty(target, key, { value });
    }
}

export function attachNodeAnalysis(
    node,
    analysis
) {
    if (
        Object.hasOwn(
            node,
            "asymptoticAnalysis"
        )
    ) {
        return;
    }

    Object.defineProperties(
        node,
        {
            asymptoticAnalysis: {
                value: analysis
            },
            bigO: {
                value:
                    analysis.notation
            }
        }
    );
}

export function attachNodeScenarioAnalysis(
    node,
    analysis
) {
    if (
        Object.hasOwn(
            node,
            "scenarioAsymptoticAnalysis"
        )
    ) {
        return;
    }

    Object.defineProperties(
        node,
        {
            scenarioAsymptoticAnalysis: {
                value: analysis
            },
            bestBigO: {
                value:
                    analysis.best.notation
            },
            worstBigO: {
                value:
                    analysis.worst.notation
            }
        }
    );
}

export function attachRecurrenceScenarioProfile(
    node,
    profile
) {
    if (
        profile == null ||
        Object.hasOwn(
            node,
            "recurrenceScenarioProfile"
        )
    ) {
        return;
    }

    Object.defineProperty(
        node,
        "recurrenceScenarioProfile",
        { value: profile }
    );
}

/**
 * Costo con el que se presenta el mejor caso de una recursión.
 *
 * @param {object} node
 * @param {object|null} [expression] El de una entrada concreta; por omisión, el
 *   mismo del peor caso.
 */
export function attachBestScenarioCost(node, expression = null) {
    if (Object.hasOwn(node, "bestScenarioCost")) {
        return;
    }

    Object.defineProperty(node, "bestScenarioCost", {
        value: Object.freeze({
            expression: expression ?? node.scenarioCost.worst,
            simplified: expression == null
                ? node.scenarioCost.simplifiedWorst
                : simplifyCostExpression(expression)
        })
    });
}

export function attachAnalysisModel(report, model) {
    attachMetadata(report, "asymptoticAnalysis", model);
}

export function attachScenarioAnalysisModel(report, model) {
    attachMetadata(report, "scenarioAsymptoticAnalysis", model);
}

export function attachRecurrenceAnalysis(node, analysis) {
    attachMetadata(node, "recurrenceAnalysis", analysis);
}

export function attachBestRecurrenceAnalysis(node, analysis) {
    attachMetadata(node, "bestRecurrenceAnalysis", analysis);
}

export function attachRecurrenceModel(report, model) {
    attachMetadata(report, "recurrenceAnalysis", model);
}

export function attachFunctionSummary(node, summary) {
    attachMetadata(node, "functionCostSummary", summary);
}

export function attachFunctionSummaryModel(report, model) {
    attachMetadata(report, "functionCostSummaries", model);
}

export function attachFunctionCallComponent(node, component) {
    attachMetadata(node, "functionCallComponent", component);
}

export function attachFunctionCallGraphModel(report, model) {
    attachMetadata(report, "functionCallGraph", model);
}

export function attachInterproceduralProvenanceModel(report, model) {
    attachMetadata(report, "interproceduralProvenance", model);
}
