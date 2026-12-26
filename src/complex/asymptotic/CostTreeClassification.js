import { createScenarioAsymptoticAnalysis } from "../scenario/index.js";
import { orderKey, withOrderMetadata } from "./AsymptoticOrder.js";
import { attachNodeAnalysis, attachNodeScenarioAnalysis } from "./CostAnalysisMetadata.js";
import { attachLineOrders } from "./LineOrders.js";
import { createAnalysis, isRecursiveNode } from "./NodeAnalysis.js";
import { recursiveBestUnknown } from "./RecursiveCostPolicy.js";
import { boundByCallees, capBestByWorst, encloseWorstCase, isConstantOrder } from "./ScenarioConclusions.js";
import {
    boundByWitnesses,
    cheapestWitness,
    describeBestOfLevels,
    describeWitness,
    withMeasureNameOf
} from "./WitnessConclusions.js";

function analyzeNodeScenarios(
    classifier,
    node,
    contexts,
    worstAnalysis,
    rootBestOrder = null
) {
    const bestContext = contexts.best;
    const cost =
        node.scenarioCost;
    const aggregate = node.amortized;
    const bestExpression =
        (aggregate?.kind === "amortized-work" ? aggregate.high : null) ??
        node.bestScenarioCost
            ?.simplified ??
        node.functionCostSummary
            ?.best ??
        cost.simplifiedBest;
    const syntacticBestAnalysis = createAnalysis(classifier,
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
    const scenarioConfidence = {
        ...cost.confidence,
        best:
            bestRecurrence?.tight === true &&
            (node.recurrenceScenarioProfile?.best?.forcedAtScale === true ||
                bestRecurrence.method === "conserved-split")
                ? "exact"
                : cost.confidence.best
    };
    if (aggregate) {
        const confidence = aggregate.tight ? "exact" : "upper-bound";
        if (worstAnalysis.order?.known) scenarioConfidence.worst = confidence;
        if (syntacticBestAnalysis.order?.known) scenarioConfidence.best = confidence;
    }
    const pair = node.recurrenceScenarioProfile?.euclidean;
    if ((pair || node.recurrenceScenarioProfile?.enumeration) &&
        node.recurrenceAnalysis?.tight && worstAnalysis.order?.known) {
        scenarioConfidence.worst = "exact";
    }
    const bounded = boundByWitnesses({
        classifier,
        node,
        contexts,
        bestAnalysis: syntacticBestAnalysis,
        worstAnalysis,
        confidence: scenarioConfidence
    });

    // Una recursión con una entrada que sale sin volver a llamarse tiene en ella
    // su mejor caso.
    if (
        isRecursiveNode(node) &&
        node.bestByLevels == null &&
        node.executionBounds != null &&
        syntacticBestAnalysis.order?.known === true
    ) {
        bounded.witnesses.best = cheapestWitness({
            classifier,
            oracles: node.earlyExitOracles ?? [],
            bounds: node.executionBounds,
            context: bestContext,
            location: node.location,
            order: syntacticBestAnalysis.order
        });
    }

    if (node.bestByLevels != null && syntacticBestAnalysis.order?.known === true) {
        describeBestOfLevels({ classifier, node, context: bestContext, best: syntacticBestAnalysis, bounded });
    }

    if (pair) {
        bounded.witnesses.best = describeWitness({ id: "divisible", label: pair.cheap });
        bounded.witnesses.worst = describeWitness({ id: "successive-remainders", label: pair.costly });
        bounded.evidence.push(pair.cheap, pair.costly);
    }

    // Recursión: una entrada testigo cuya recurrencia alcanza el orden del
    // peor caso lo vuelve ajustado.
    if (
        bounded.confidence.worst !== "exact" &&
        worstAnalysis?.order?.known === true &&
        (node.witnessWorstOrders ?? []).some(order =>
            orderKey(withMeasureNameOf(node, order)) === orderKey(worstAnalysis.order)
        )
    ) {
        bounded.confidence = {
            ...bounded.confidence,
            worst: "exact"
        };
        bounded.rules = { ...bounded.rules, worst: "witness-recurrence" };
        bounded.evidence = [
            ...bounded.evidence,
            `Con una entrada testigo la recursión cuesta al menos ${worstAnalysis.notation.replace(/^O/u, "Ω")}: el peor caso es ${worstAnalysis.notation.replace(/^O/u, "Θ")}.`
        ];
    }
    // Recursión con pivote libre: toda ejecución cuesta al menos el orden
    // del reparto equilibrado; es una cota inferior del mejor caso.
    if (
        bounded.bestAnalysis?.order?.known !== true &&
        node.recursiveBestLower?.known === true
    ) {
        bounded.bestAnalysis = createAnalysis(
            classifier,
            bestExpression,
            bestContext,
            node.location,
            withOrderMetadata(withMeasureNameOf(node, node.recursiveBestLower), {
                boundKind: "lower"
            })
        );
        bounded.confidence = {
            ...bounded.confidence,
            best: "lower-bound"
        };
        const mixed = node.recurrenceAnalysis?.method === "mixed-envelope";
        bounded.rules = { ...bounded.rules, best: mixed ? "mixed-envelope" : "variable-split" };
        bounded.evidence = [
            ...bounded.evidence,
            `${mixed ? "Con cualquier combinación de ramas" : "Con cualquier pivote"}, toda ejecución cuesta al menos ${bounded.bestAnalysis.notation.replace(/^O/u, "Ω")}.`
        ];
    }

    const bestAnalysis = capBestByWorst(
        bounded.bestAnalysis,
        worstAnalysis
    );

    if (bestAnalysis !== bounded.bestAnalysis) {
        bounded.rules = { ...bounded.rules, best: "capped-by-worst" };
    }

    // Un mejor caso O(1) es Θ(1): toda ejecución cuesta al menos una
    // constante.
    if (
        isConstantOrder(bestAnalysis) &&
        bounded.confidence.best !== "exact"
    ) {
        bounded.confidence = {
            ...bounded.confidence,
            best: "exact"
        };
        bounded.rules = {
            ...bounded.rules,
            best: bounded.rules.best ?? "constant"
        };
    }
    const enclosure = encloseWorstCase(
        bestAnalysis,
        worstAnalysis,
        bounded.confidence
    );
    const inherited = boundByCallees({
        classifier,
        node,
        contexts,
        confidence: enclosure.confidence,
        provenBy: bounded.rules
    });
    const enclosed = {
        confidence: inherited.confidence,
        evidence: [...enclosure.evidence, ...inherited.evidence]
    };
    const rules = {
        best:
            inherited.rules.best ??
            bounded.rules.best ??
            recurrenceRule(bestRecurrence),
        worst:
            inherited.rules.worst ??
            (
                enclosed.confidence.worst === "exact" &&
                bounded.confidence.worst !== "exact"
                    ? "enclosure"
                    : bounded.rules.worst ??
                        recurrenceRule(node.recurrenceAnalysis)
            )
    };

    if (aggregate) {
        for (const key of ["best", "worst"]) {
            if (!rules[key] || ["input-independent", "universal-lower"].includes(rules[key])) {
                rules[key] = aggregate.rules?.length === 1 && aggregate.rules[0] === "prime-multiples"
                    ? "prime-multiples" : "amortized-work";
            }
        }
    }
    return createScenarioAsymptoticAnalysis({
        best: bestAnalysis,
        worst: worstAnalysis,
        confidence: enclosed.confidence,
        witnesses: bounded.witnesses,
        rules,
        floor: bounded.floor,
        assumptions:
            cost.assumptions,
        evidence: [
            ...cost.evidence,
            ...(aggregate?.evidence ?? []),
            ...(node
                .recurrenceScenarioProfile
                ?.evidence ?? []),
            ...bounded.evidence,
            ...enclosed.evidence
        ],
        location:
            node.location
    });
}

/**
 * La regla de una recurrencia es su método de solución (teorema maestro,
 * raíz característica, pivote libre…).
 */
function recurrenceRule(analysis) {
    return typeof analysis?.method === "string"
        ? `recurrence:${analysis.method}`
        : null;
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
            node.amortized?.high ?? node.simplifiedCostExpression,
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
            contexts,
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

    if (node.type === "FunctionDeclaration") {
        attachLineOrders(classifier, node, contexts);
    }
}
