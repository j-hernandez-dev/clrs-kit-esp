import { metamorphicCatalog } from "../fixtures/complexity-metamorphic-catalog.js";
import { checkTransformations } from "./ComplexityMetamorphic.js";
import { evaluateBenchmarks } from "./ComplexityBenchmarks.js";
import { differentialSample, validateRange } from "./ComplexitySampling.js";

// Ni repetir la fuente de una semilla ni mover el orden de los lotes
// debe cambiar la cantidad de pruebas metamórficas que se acreditan.
export async function transformationSample({ seed, metaCount }) {
    const groups = {};
    const seen = new Set();
    for (const entry of metamorphicCatalog({ seed, count: metaCount })) {
        const group = groups[entry.group] ??= {
            requested: 0, distinct: 0, pairs: 0, comparisons: 0,
            statuses: {}, rules: {}, findings: []
        };
        group.requested++;
        if (entry.group === "generated") {
            if (seen.has(entry.source)) continue;
            seen.add(entry.source);
        }
        group.distinct++;
        for (const pair of await checkTransformations(entry, { maxAttempts: 0 })) {
            const { id, rule, status, executions } = pair;
            group.pairs++;
            group.comparisons += executions ?? 0;
            group.statuses[status] = (group.statuses[status] ?? 0) + 1;
            group.rules[rule] = (group.rules[rule] ?? 0) + 1;
            if (status !== "stable") group.findings.push({ id, rule, status });
        }
    }
    return groups;
}

// El JSON de calidad conserva las mediciones completas. Aquí basta con
// identificar los resultados no ajustados y separar las familias.
export function catalogSummary(group) {
    const { entries, both, best, worst, scenarios, termination, cases } = group;
    const families = new Map();
    const partial = [];
    let series = 0;
    let measurements = 0;
    for (const { id, family, scenario, status, expected, notation, empirical } of cases) {
        const f = families.get(family) ?? { scenarios: 0, theta: 0 };
        families.set(family, f);
        f.scenarios++;
        if (status === "theta") f.theta++;
        else partial.push({ id, scenario, status, expected, notation });
        series += empirical.length;
        for (const profile of empirical) measurements += profile.measurements.length;
    }
    return {
        entries, both, best: best.accuracy, worst: worst.accuracy, scenarios, termination,
        series, measurements, families: Object.fromEntries(families), partial
    };
}

export function samplingViolations({ differential, metamorphic }, options) {
    const violations = [];
    for (const family of ["ciclos", "recursion"]) {
        const group = differential[family];
        const prefix = "Diferencial " + family + ": ";
        if (group?.seeds !== options.count || !group.distinct || !group.compared || !group.checked) {
            violations.push(prefix + "muestra incompleta o sin contrastes consistentes.");
            continue;
        }
        const attempted = group.checked + group.contradictions +
            Object.values(group.inconclusive).reduce((a, b) => a + b, 0);
        if (options.count >= 80 && (group.withClaims < 0.8 * group.distinct || group.checked < 0.8 * attempted)) {
            violations.push(prefix + "cobertura por debajo del 80 % de fuentes o contrastes.");
        }
        if (group.errors || group.contradictions) {
            violations.push(prefix + group.errors + " errores y " + group.contradictions + " contradicciones.");
        }
    }
    for (const name of ["reference", "adversarial", "generated"]) {
        const group = metamorphic[name];
        if (!group?.pairs || !group.comparisons ||
            (name === "generated" && group.requested !== 2 * options.metaCount)) {
            violations.push("Sin pares ejecutados: " + name);
            continue;
        }
        for (const { id, rule, status } of group.findings) {
            if (status === "gain" || (status === "inconclusive" && name === "generated")) continue;
            violations.push("Transformación " + id + "/" + rule + ": " + status);
        }
    }
    return violations;
}

export async function validateComplexity({ seed = 1, count = 10, metaCount = 2, jobs = 1 } = {}) {
    validateRange(seed, count);
    validateRange(seed, metaCount);
    const options = { seed, count, metaCount, jobs };
    const differential = await differentialSample(options);
    const metamorphic = await transformationSample(options);
    const bench = await evaluateBenchmarks({ transfer: true });
    const violations = [...bench.violations, ...samplingViolations({ differential, metamorphic }, options)];
    return {
        version: 1, options, node: process.version,
        references: catalogSummary(bench.references), variants: catalogSummary(bench.variants),
        transfer: catalogSummary(bench.transfer), generalization: bench.generalization,
        controls: bench.controls.length, matrix: bench.characterization.cases.length,
        differential, metamorphic, violations
    };
}
