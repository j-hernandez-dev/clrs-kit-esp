import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "../algebra/CostExpressionSimplifier.js";
import { createIterationAnalysis, IterationAnalysisKind, IterationProgression } from "./IterationAnalysis.js";
import { numericValue } from "./LoopCostValues.js";
import { createLoopTransition, deriveLoopInvariantAnalysis } from "./LoopProof.js";
import { createLoopTrajectory } from "./LoopTrajectory.js";
import {
    createTerminationAnalysis,
    terminatingAnalysis,
    unresolvedTermination
} from "./TerminationAnalysis.js";

/**
 * Resultado del análisis de un ciclo: sus vueltas y por qué termina, o el motivo
 * por el que no se pudieron determinar.
 */

export function createTransition({
    node,
    variable,
    condition,
    update,
    start,
    bound,
    boundKind,
    pathAnalysis,
    relational = null,
    nonlinear = null
}) {
    return createLoopTransition({
        variable,
        condition,
        update,
        start,
        bound,
        boundKind,
        pathAnalysis,
        relational,
        nonlinear,
        location: node.location
    });
}

export function enrichProgressionAnalysis(
    analysis,
    transition
) {
    const trajectory =
        createLoopTrajectory({
            transition,
            iterations:
                analysis.iterations
        });
    const invariants =
        deriveLoopInvariantAnalysis(
            transition
        );
    const termination = analysis.termination == null
        ? null
        : createTerminationAnalysis({
            ...analysis.termination,
            transition,
            invariants,
            evidence: [
                ...analysis.termination.evidence,
                ...invariants.evidence
            ]
        });

    return createIterationAnalysis({
        ...analysis,
        transition,
        trajectory,
        invariants,
        termination
    });
}

function rankingKindFor(progression) {
    switch (progression) {
        case IterationProgression.ADDITIVE:
            return "linear-distance";
        case IterationProgression
            .MULTIPLICATIVE:
            return "logarithmic-ratio";
        case IterationProgression.AFFINE:
            return "affine-fixed-point";
        case IterationProgression.EXPONENTIAL:
            return "iterated-logarithmic";
        default:
            return "constant-bound";
    }
}

function terminationEvidenceFor(
    progression,
    pathAnalysis,
    evidence
) {
    const result = [...evidence];
    const progressionEvidence =
        {
            [IterationProgression.ADDITIVE]:
                "Cada camino que continúa reduce una distancia lineal hacia el límite.",
            [IterationProgression.MULTIPLICATIVE]:
                "Cada camino que continúa reduce una razón geométrica hacia el límite.",
            [IterationProgression.AFFINE]:
                "Cada camino que continúa reduce la distancia transformada respecto del punto fijo.",
            [IterationProgression.EXPONENTIAL]:
                "Cada camino que continúa acelera el crecimiento de la variable de control mediante una potencia."
        }[progression];

    if (progressionEvidence != null) {
        result.push(progressionEvidence);
    }

    if (pathAnalysis?.hasEarlyExit) {
        result.push(
            "Los caminos restantes salen de la función mediante retornar."
        );
    }

    return [...new Set(result)];
}

export function createKnownIteration({
    node,
    variable,
    progression,
    iterations,
    exact,
    assumptions = [],
    updates = [],
    boundKind = "tight",
    pathAnalysis = null,
    terminationEvidence = [],
    relational = null,
    nonlinear = null,
    ranking = null
}) {
    const simplified =
        simplifyCostExpression(
            iterations
        );

    return createIterationAnalysis({
        kind:
            numericValue(simplified) == null
                ? (
                    [
                        IterationProgression
                            .MULTIPLICATIVE,
                        IterationProgression.AFFINE,
                        IterationProgression
                            .EXPONENTIAL
                    ].includes(progression)
                        ? IterationAnalysisKind
                            .LOGARITHMIC
                        : IterationAnalysisKind
                            .SYMBOLIC
                )
                : IterationAnalysisKind
                    .CONSTANT,
        progression,
        iterations: simplified,
        variable,
        exact,
        assumptions,
        updates,
        boundKind,
        pathAnalysis,
        transition: ranking?.composition ?? null,
        termination:
            terminatingAnalysis({
                transition: ranking?.composition ?? null,
                rankingFunction:
                    simplified,
                rankingKind:
                    rankingKindFor(
                        progression
                    ),
                pathAnalysis,
                evidence:
                    terminationEvidenceFor(
                        ranking?.composition ? IterationProgression.UNKNOWN : progression,
                        pathAnalysis,
                        terminationEvidence
                    ),
                location:
                    node.location
            }),
        relational,
        nonlinear,
        ranking,
        location: node.location
    });
}

export function createUnknownIteration(
    node,
    code,
    message,
    variable = null,
    options = {}
) {
    return createIterationAnalysis({
        kind:
            IterationAnalysisKind.UNKNOWN,
        progression:
            IterationProgression.UNKNOWN,
        iterations:
            Cost.unknown(),
        variable,
        exact: false,
        code,
        message,
        pathAnalysis:
            options.pathAnalysis ??
            null,
        termination:
            unresolvedTermination({
                code,
                message,
                pathAnalysis:
                    options
                        .pathAnalysis ??
                    null,
                evidence:
                    options.evidence ?? [],
                location:
                    node.location
            }),
        location: node.location
    });
}
