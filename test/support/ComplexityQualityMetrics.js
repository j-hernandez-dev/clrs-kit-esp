import { REFERENCE_SCENARIOS, ReferenceClassification as Kind } from "./ComplexityReferenceEvaluation.js";
import { compareVariantsWithOriginals } from "./ComplexityVariantsComparison.js";

function rate(numerator, denominator) {
    return {
        numerator,
        denominator,
        percent: denominator === 0 ? null : Math.round(1000 * numerator / denominator) / 10
    };
}

// Las clasificaciones del oráculo no se modifican. Para puntuar se exige
// además evidencia completa: lo no contrastado nunca es un acierto.
function evidence({ classification, claim, claimCheck, catalogCheck, symbolic }) {
    if (catalogCheck.verdict !== "consistent") {
        return Kind.UNVERIFIABLE;
    }
    if (classification === Kind.UNSOUND || claimCheck.verdict === "contradiction") {
        return Kind.UNSOUND;
    }
    if (claim.outcome === "conditional" || claim.conditions.length > 0) {
        return Kind.CONDITIONAL;
    }
    if (classification === Kind.UNKNOWN || classification === Kind.UNVERIFIABLE) {
        return classification;
    }
    if (claimCheck.verdict !== "consistent" || symbolic.comparison == null) {
        return Kind.UNVERIFIABLE;
    }
    if (classification === Kind.THETA && (
        claim.outcome !== "exact" || claim.confidence !== "exact" ||
        claim.boundKind !== "tight" || symbolic.comparison !== 0
    )) {
        return Kind.UNVERIFIABLE;
    }
    return classification;
}

function count(items, keys) {
    const totals = Object.fromEntries(keys.map(key => [key, 0]));
    for (const key of items) {
        if (!Object.hasOwn(totals, key)) {
            throw new TypeError(`Categoría de calidad desconocida: ${key}`);
        }
        totals[key] += 1;
    }
    return totals;
}

function summarizeScenarios(rows) {
    const counts = count(rows.map(row => row.status), Object.values(Kind));
    const useful = counts.theta + counts["upper-tight"] + counts["upper-loose"] + counts.lower;
    return {
        counts,
        accuracy: rate(counts.theta, rows.length),
        soundness: rate(useful, useful + counts.unsound),
        coverage: rate(useful, rows.length),
        uncertainty: rate(counts.unknown + counts.conditional + counts.unverifiable, rows.length)
    };
}

// Una función puede tener varios ciclos y a la vez ser recursiva. Su
// evidencia local se consolida una sola vez, no dos veces por escenario.
export function summarizeTermination(results) {
    const counts = count(results.map(result => result.termination), [
        "terminates", "non-terminating", "may-terminate", "unknown", "not-applicable", "excluded"
    ]);
    const applicable = results.length - counts["not-applicable"] - counts.excluded;
    return {
        counts,
        proven: rate(counts.terminates, applicable),
        decided: rate(counts.terminates + counts["non-terminating"], applicable),
        unresolved: results.filter(item => ["unknown", "may-terminate"].includes(item.termination))
            .map(item => item.id)
    };
}

export function summarizeQuality(results) {
    const cases = results.flatMap(({ id, family, scenarios }) => REFERENCE_SCENARIOS.map(scenario => {
        const item = scenarios[scenario];
        return {
            id, family, scenario, status: evidence(item),
            outcome: item.claim.outcome, notation: item.claim.notation, expected: item.expected,
            symbolic: item.symbolic,
            empirical: item.profiles.map(({ name, catalogCheck, claimCheck, measurements }) => ({
                name, catalogCheck, claimCheck,
                measurements: measurements.map(({ size, steps, locationSteps, librarySteps, status }) =>
                    ({ size, steps, locationSteps, librarySteps, status }))
            })),
            codes: item.claim.unknownCodes, conditions: item.claim.conditions
        };
    }));
    const incomplete = new Set(cases.filter(row => row.status !== Kind.THETA).map(row => row.id));
    const uncertain = cases.filter(row => [Kind.CONDITIONAL, Kind.UNKNOWN, Kind.UNVERIFIABLE].includes(row.status));
    const reasons = new Map();
    for (const row of uncertain) {
        for (const code of new Set(row.codes)) {
            reasons.set(code, (reasons.get(code) ?? 0) + 1);
        }
    }
    return {
        entries: results.length,
        both: rate(results.length - incomplete.size, results.length),
        best: summarizeScenarios(cases.filter(row => row.scenario === "best")),
        worst: summarizeScenarios(cases.filter(row => row.scenario === "worst")),
        scenarios: summarizeScenarios(cases),
        uncertaintyCodes: Object.fromEntries([...reasons].sort((a, b) => b[1] - a[1])),
        termination: summarizeTermination(results),
        cases
    };
}

// Comparamos la misma ejecución, no una versión anterior del original.
// Una variante cuyo original no tenía Θ no puede "conservarla".
export function summarizeGeneralization(catalog, references, variants) {
    const index = ({ cases }) => {
        const entries = new Map();
        for (const { id, scenario, status } of cases) {
            if (!entries.has(id)) {
                entries.set(id, {});
            }
            entries.get(id)[scenario] = { classification: status };
        }
        return entries;
    };
    const originals = index(references);
    const rewrites = index(variants);
    for (const { id, variantOf } of catalog) {
        if (!originals.has(variantOf) || !rewrites.has(id)) {
            throw new Error(`Falta el par de generalización ${variantOf} → ${id}`);
        }
    }
    const comparison = compareVariantsWithOriginals(
        catalog,
        Array.from(rewrites, ([id, scenarios]) => ({ id, scenarios })),
        { entries: Object.fromEntries(originals) }
    );
    return {
        pairs: comparison.total,
        originals: new Set(catalog.map(item => item.variantOf)).size,
        retained: rate(comparison.conservedTheta, comparison.thetaOriginal),
        lost: comparison.lost,
        gained: comparison.rows.filter(row => row.status === "gained").map(row => row.id)
    };
}

// Sólo observación local. No utilizar tiempos ni memoria como umbrales de CI.
export function summarizePerformance(samples) {
    const sorted = [...samples].sort((a, b) => a.ms - b.ms);
    const percentile = p => sorted[Math.ceil(sorted.length * p) - 1]?.ms ?? null;
    const totalMs = samples.reduce((sum, sample) => sum + sample.ms, 0);
    return {
        count: samples.length,
        totalMs,
        medianMs: percentile(0.5),
        p95Ms: percentile(0.95),
        maxMs: percentile(1),
        slowest: sorted.at(-1)?.id ?? null,
        samples
    };
}
