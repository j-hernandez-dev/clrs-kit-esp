import {
    localizeSourceLocation
} from "../../../src/api/shared/visualization.js";

const COVERAGE_KINDS = new Set([
    "statement",
    "branch",
    "loop",
    "function"
]);

/**
 * Reduce el mensaje del Host a datos seguros para la vista y transforma las
 * ubicaciones absolutas al origen del fragmento que representa el diagrama.
 */
export function createDiagramCoverageState(
    source,
    sourceOrigin = null
) {
    if (
        source == null ||
        typeof source !== "object"
    ) {
        return null;
    }

    const points = Array.isArray(source.points)
        ? source.points
            .map(point => normalizePoint(
                point,
                sourceOrigin
            ))
            .filter(Boolean)
        : [];

    return Object.freeze({
        revision:
            nonNegativeInteger(
                source.revision
            ) ?? 0,
        complete: source.complete === true,
        truncated: source.truncated === true,
        testCount:
            nonNegativeInteger(
                source.testCount
            ) ?? 0,
        evidenceTestCount:
            nonNegativeInteger(
                source.evidenceTestCount
            ) ?? 0,
        summary: normalizeSummary(
            source.summary
        ),
        points: Object.freeze(points)
    });
}

function normalizePoint(point, sourceOrigin) {
    if (
        point == null ||
        typeof point !== "object" ||
        !COVERAGE_KINDS.has(point.kind)
    ) {
        return null;
    }

    const location = localizeSourceLocation(
        point.location,
        sourceOrigin
    );

    if (location == null) {
        return null;
    }

    return Object.freeze({
        pointId: String(point.pointId ?? ""),
        kind: point.kind,
        name:
            typeof point.name === "string"
                ? point.name
                : null,
        location: Object.freeze(location),
        hitCount:
            nonNegativeInteger(
                point.hitCount
            ) ?? 0,
        outcomeCounts: Object.freeze({
            true:
                nonNegativeInteger(
                    point.outcomeCounts?.true
                ) ?? 0,
            false:
                nonNegativeInteger(
                    point.outcomeCounts?.false
                ) ?? 0
        })
    });
}

function normalizeSummary(source) {
    const summary = source != null &&
        typeof source === "object"
        ? source
        : {};

    return Object.freeze({
        totalPoints:
            nonNegativeInteger(
                summary.totalPoints
            ) ?? 0,
        coveredPoints:
            nonNegativeInteger(
                summary.coveredPoints
            ) ?? 0,
        totalBranchOutcomes:
            nonNegativeInteger(
                summary.totalBranchOutcomes
            ) ?? 0,
        coveredBranchOutcomes:
            nonNegativeInteger(
                summary.coveredBranchOutcomes
            ) ?? 0,
        totalLoopOutcomes:
            nonNegativeInteger(
                summary.totalLoopOutcomes
            ) ?? 0,
        coveredLoopOutcomes:
            nonNegativeInteger(
                summary.coveredLoopOutcomes
            ) ?? 0
    });
}

function nonNegativeInteger(value) {
    return Number.isSafeInteger(value) &&
        value >= 0
        ? value
        : null;
}
