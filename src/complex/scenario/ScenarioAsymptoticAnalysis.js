import {
    AsymptoticAnalysisStatus
} from "../asymptotic/AsymptoticAnalysis.js";

export function createScenarioAsymptoticAnalysis({
    best,
    worst,
    confidence,
    assumptions = [],
    evidence = [],
    location = null,
    witnesses = null,
    rules = null,
    floor = null
}) {
    return Object.freeze({
        best,
        worst,
        // Cota inferior demostrada de toda ejecución, si dice algo.
        floor,
        // Entrada testigo que realiza cada escenario ({ id, label }) y regla
        // que decidió su cota; los consume la presentación.
        witnesses: Object.freeze({
            best: witnesses?.best ?? null,
            worst: witnesses?.worst ?? null
        }),
        rules: Object.freeze({
            best: rules?.best ?? null,
            worst: rules?.worst ?? null
        }),
        status:
            scenarioStatus(
                best,
                worst
            ),
        confidence:
            Object.freeze({
                best:
                    effectiveConfidence(
                        confidence?.best,
                        best
                    ),
                worst:
                    effectiveConfidence(
                        confidence?.worst,
                        worst
                    )
            }),
        assumptions:
            Object.freeze([
                ...assumptions
            ]),
        evidence:
            Object.freeze([
                ...evidence
            ]),
        location:
            location == null
                ? null
                : Object.freeze({
                    ...location
                })
    });
}

function effectiveConfidence(
    confidence,
    analysis
) {
    if (analysis?.boundKind === "upper") {
        return "upper-bound";
    }

    if (analysis?.boundKind === "lower") {
        return "lower-bound";
    }

    if (analysis?.boundKind === "unknown") {
        return "unknown";
    }

    return confidence ?? "unknown";
}

function scenarioStatus(best, worst) {
    if (
        best.status ===
            AsymptoticAnalysisStatus
                .DETERMINED &&
        worst.status ===
            AsymptoticAnalysisStatus
                .DETERMINED
    ) {
        return "determined";
    }

    if (
        best.status ===
            AsymptoticAnalysisStatus
                .UNKNOWN &&
        worst.status ===
            AsymptoticAnalysisStatus
                .UNKNOWN
    ) {
        return "unknown";
    }

    if (
        best.status !==
            AsymptoticAnalysisStatus
                .UNKNOWN &&
        worst.status !==
            AsymptoticAnalysisStatus
                .UNKNOWN &&
        (
            best.status ===
                AsymptoticAnalysisStatus
                    .CONDITIONAL ||
            worst.status ===
                AsymptoticAnalysisStatus
                    .CONDITIONAL
        )
    ) {
        return "conditional";
    }

    return "partial";
}
