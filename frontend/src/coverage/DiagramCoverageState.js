const COVERAGE_KINDS = new Set([
    "statement",
    "branch",
    "loop",
    "function"
]);

/**
 * Reduce el mensaje del Host a datos seguros para la vista. Las ubicaciones
 * son del archivo, igual que las de las figuras, también en un fragmento.
 */
export function createDiagramCoverageState(source) {
    if (
        source == null ||
        typeof source !== "object"
    ) {
        return null;
    }

    const points = Array.isArray(source.points)
        ? source.points
            .map(normalizePoint)
            .filter(Boolean)
        : [];

    return Object.freeze({
        revision:
            nonNegativeInteger(
                source.revision
            ) ?? 0,
        complete: source.complete === true,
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

/**
 * El porcentaje que muestra VS Code para el mismo archivo: además de cada
 * instrucción y función, cuentan los dos resultados de cada condición.
 */
export function getCoveragePercentage({ summary }) {
    const total = summary.totalPoints + summary.totalBranchOutcomes + summary.totalLoopOutcomes;
    const covered = summary.coveredPoints + summary.coveredBranchOutcomes + summary.coveredLoopOutcomes;

    return total === 0 ? 0 : Math.round(covered * 100 / total);
}

function normalizePoint(point) {
    if (
        point == null ||
        typeof point !== "object" ||
        !COVERAGE_KINDS.has(point.kind)
    ) {
        return null;
    }

    if (nonNegativeInteger(point.location?.startLine) == null) {
        return null;
    }

    return Object.freeze({
        pointId: String(point.pointId ?? ""),
        kind: point.kind,
        name:
            typeof point.name === "string"
                ? point.name
                : null,
        location: Object.freeze({ ...point.location }),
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
