import { createAsymptoticAnalysis } from "./AsymptoticAnalysis.js";
import { analyzeAsymptoticConditions } from "./AsymptoticCondition.js";
import { createUnknownOrder } from "./AsymptoticOrder.js";
import { createScenarioAsymptoticAnalysis } from "../scenario/index.js";
import { recursiveBestUnknown } from "./RecursiveCostPolicy.js";
import { attachNodeAnalysis, attachNodeScenarioAnalysis } from "./CostAnalysisMetadata.js";

function analyzeNodeScenarios(
    classifier,
    node,
    bestContext,
    worstAnalysis,
    rootBestOrder = null
) {
    const cost =
        node.scenarioCost;
    const bestExpression =
        node.bestScenarioCost
            ?.simplified ??
        node.functionCostSummary
            ?.best ??
        cost.simplifiedBest;
    const bestAnalysis = createAnalysis(classifier,
        bestExpression,
        bestContext,
        node.location,
        rootBestOrder ??
            (isRecursiveNode(node)
                ? recursiveBestUnknown(
                    node.functionCostSummary
                        ?.name ??
                    "la función"
                )
                : null)
    );
    const bestRecurrence =
        node.bestRecurrenceAnalysis ??
        null;
    const confidence = {
        ...cost.confidence,
        best:
            bestRecurrence?.tight === true &&
            node.recurrenceScenarioProfile
                ?.best?.forcedAtScale === true
                ? "exact"
                : cost.confidence.best
    };

    return createScenarioAsymptoticAnalysis({
        best: bestAnalysis,
        worst: worstAnalysis,
        confidence,
        assumptions:
            cost.assumptions,
        evidence: [
            ...cost.evidence,
            ...(node
                .recurrenceScenarioProfile
                ?.evidence ?? [])
        ],
        location:
            node.location
    });
}

function createAnalysis(
    classifier,
    expression,
    context,
    location,
    order = null
) {
    const resolvedOrder =
        order ??
        classifier.classify(
            expression,
            context
        );
    const safeOrder =
        unresolvedOrderSymbols(
            resolvedOrder,
            context?.allowedSymbols
        );
    const conditions =
        analyzeAsymptoticConditions(
            expression,
            context
        );

    return createAsymptoticAnalysis(
        safeOrder,
        location,
        {
            conditions:
                conditions.conditions
        }
    );
}

function isRecursiveNode(node) {
    return Boolean(
        node?.functionCostSummary
            ?.directRecursion?.worst ||
        node?.functionCallComponent
            ?.mutual
    );
}

function unresolvedOrderSymbols(
    order,
    allowedSymbols
) {
    if (
        !order?.known ||
        !(allowedSymbols instanceof Set)
    ) {
        return order;
    }

    const symbols = new Set();

    for (const term of order.terms ?? []) {
        Object.keys(term.polynomial ?? {})
            .forEach(name =>
                symbols.add(name)
            );
        Object.keys(term.logarithmic ?? {})
            .forEach(name =>
                symbols.add(name)
            );

        for (const factor of term.specialFactors ?? []) {
            if (factor.variable != null) {
                symbols.add(factor.variable);
            }

            const exponentSymbol =
                symbolFromExpressionKey(
                    factor.exponentKey
                );

            if (exponentSymbol != null) {
                symbols.add(exponentSymbol);
            }
        }
    }

    const unresolved = [...symbols]
        .filter(name =>
            !allowedSymbols.has(name)
        )
        .sort();

    return unresolved.length === 0
        ? order
        : createUnknownOrder(
            "CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED",
            `El orden conserva símbolos locales sin una relación demostrada con las entradas: ${unresolved.join(", ")}.`
        );
}

function symbolFromExpressionKey(key) {
    if (typeof key !== "string") {
        return null;
    }

    try {
        const expression = JSON.parse(key);

        return expression?.kind === "symbol"
            ? expression.name ?? null
            : null;
    } catch {
        return null;
    }
}

export function classifyCostTree(
    classifier,
    node,
    contexts,
    records,
    rootOrder = null,
    scenarioRecords = [],
    rootBestOrder = null
) {
    const existing =
        node.asymptoticAnalysis ??
        null;
    const analysis =
        existing ??
        createAnalysis(classifier,
            node
                .simplifiedCostExpression,
            contexts.worst,
            node.location,
            rootOrder
        );

    attachNodeAnalysis(
        node,
        analysis
    );
    const scenarioAnalysis =
        analyzeNodeScenarios(classifier,
            node,
            contexts.best,
            analysis,
            rootBestOrder
        );

    attachNodeScenarioAnalysis(
        node,
        scenarioAnalysis
    );
    records.push({
        node,
        analysis
    });
    scenarioRecords.push({
        node,
        analysis:
            scenarioAnalysis
    });

    for (
        const instruction
        of node.instructions ?? []
    ) {
        classifyCostTree(classifier,
            instruction,
            contexts,
            records,
            null,
            scenarioRecords,
            null
        );
    }
}
