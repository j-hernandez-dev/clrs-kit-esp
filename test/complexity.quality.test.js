import assert from "node:assert/strict";
import test from "node:test";
import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { complexityCoverageMatrix } from "./fixtures/complexity-coverage-matrix.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { evaluateReferenceEntry } from "./support/ComplexityReferenceEvaluation.js";
import {
    summarizeGeneralization, summarizePerformance, summarizeQuality, summarizeTermination
} from "./support/ComplexityQualityMetrics.js";

const linear = await evaluateReferenceEntry(complexityReferenceCatalog.find(item => item.id === "array-sum"));
const exact = linear.scenarios.best;
function entry(id, best, worst) {
    return { ...linear, id, scenarios: { best, worst } };
}
function example(classification, outcome, comparison) {
    return {
        ...exact,
        classification,
        symbolic: { comparison },
        claim: { ...exact.claim, outcome, confidence: outcome }
    };
}
const upper = example("upper-tight", "upper-bound", 0);
const lower = example("lower", "lower-bound", -1);

test("calidad: Θ, cotas útiles y afirmaciones falsas tienen denominadores diferentes", () => {
    const failed = { ...exact, classification: "unsound", claimCheck: { verdict: "contradiction" } };
    const report = summarizeQuality([linear, entry("parcial", upper, lower), entry("error", exact, failed)]);
    assert.deepEqual(report.both, { numerator: 1, denominator: 3, percent: 33.3 });
    assert.equal(report.best.accuracy.numerator, 2);
    assert.equal(report.worst.accuracy.numerator, 1);
    assert.equal(report.scenarios.accuracy.percent, 50);
    assert.equal(report.scenarios.soundness.percent, 83.3);
    assert.equal(report.scenarios.coverage.numerator, 5);
    assert.equal(report.scenarios.uncertainty.numerator, 0);
    assert.equal(report.scenarios.counts.unsound, 1);
    assert.equal(report.cases.find(row => row.status === "unsound").id, "error");
});

test("calidad: incertidumbre y falta de evidencia no inflan la solidez", () => {
    const unknown = example("unknown", "unknown", null);
    unknown.claim.unknownCodes = ["A", "A", "B"];
    const conditional = example("unknown", "conditional", null);
    const unmeasured = { ...exact, claimCheck: { verdict: "unverifiable" } };
    const noOracle = { ...exact, catalogCheck: { verdict: "contradiction" } };
    const result = summarizeQuality([entry("a", unknown, conditional), entry("b", unmeasured, noOracle)]);
    assert.equal(result.scenarios.uncertainty.percent, 100);
    assert.equal(result.scenarios.counts.unverifiable, 2);
    assert.equal(result.scenarios.counts.conditional, 1);
    assert.equal(result.scenarios.counts.unknown, 1);
    assert.equal(result.scenarios.coverage.percent, 0);
    assert.equal(result.scenarios.soundness.percent, null);
    assert.deepEqual(result.uncertaintyCodes, { A: 1, B: 1 });
    assert.equal(summarizeQuality([]).both.percent, null);
});

test("generalización: distingue conservar, perder y ganar, incluso con varios pares por original", () => {
    const catalog = [
        { id: "igual", variantOf: linear.id },
        { id: "pierde", variantOf: linear.id },
        { id: "gana", variantOf: "otro" }
    ];
    const references = summarizeQuality([linear, entry("otro", upper, upper)]);
    const variants = summarizeQuality([
        entry("igual", exact, exact), entry("pierde", exact, upper), entry("gana", exact, exact)
    ]);
    const result = summarizeGeneralization(catalog, references, variants);
    assert.deepEqual(result.retained, { numerator: 1, denominator: 2, percent: 50 });
    assert.equal(result.originals, 2);
    assert.deepEqual(result.lost, ["pierde"]);
    assert.deepEqual(result.gained, ["gana"]);
    assert.throws(() => summarizeGeneralization(catalog, summarizeQuality([linear]), variants), /otro/);
});

test("terminación local: sólo cuenta la función objetivo y separa no terminar de no poder decidir", () => {
    const cases = [
        "constant-cost", "linear-loop", "master-recurrence", "mixed-scc-upper-bound",
        "proven-non-termination", "mutable-loop-bound", "recurrence-without-base"
    ].map(id => ({ id, ...analyzeCoverageCase(complexityCoverageMatrix.find(item => item.id === id)) }));
    const result = summarizeTermination(cases);
    assert.deepEqual(result.proven, { numerator: 3, denominator: 6, percent: 50 });
    assert.equal(result.decided.numerator, 4);
    assert.equal(result.counts["non-terminating"], 1);
    assert.equal(result.counts["may-terminate"], 1);
    assert.equal(result.counts["not-applicable"], 1);
    assert.deepEqual(result.unresolved, ["mutable-loop-bound", "recurrence-without-base"]);
    const isolated = analyzeCoverageCase({
        functionName: "F",
        source: "G()\n    mientras VERDAD\n        escribir 1\nF()\n    retornar 1"
    });
    assert.equal(isolated.termination, "not-applicable");
    assert.equal(summarizeTermination([isolated]).proven.percent, null);
});

test("rendimiento: percentiles por rango, sin ordenar ni contaminar el registro original", () => {
    const samples = Array.from({ length: 20 }, (_, i) => ({ id: String(i), ms: 20 - i }));
    const result = summarizePerformance(samples);
    assert.equal(result.totalMs, 210);
    assert.equal(result.medianMs, 10);
    assert.equal(result.p95Ms, 19);
    assert.equal(result.maxMs, 20);
    assert.equal(result.slowest, "0");
    assert.equal(samples[0].ms, 20);
    assert.equal(summarizePerformance([]).p95Ms, null);
    assert.ok(!("performance" in summarizeQuality([linear])));
});
