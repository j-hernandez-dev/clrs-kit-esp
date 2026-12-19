import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { complexityVariantsCatalog } from "./fixtures/complexity-variants-catalog.js";
import { complexityTransferCatalog as catalog } from "./fixtures/complexity-transfer-catalog.js";
import { evaluateReferenceCatalog, createReferenceBaseline } from "./support/ComplexityReferenceEvaluation.js";
import { assertCatalogPrecision } from "./support/ComplexityPrecisionContract.js";
import { summarizeQuality } from "./support/ComplexityQualityMetrics.js";
import { differentialSample, runSample, samplingPlan, summarizeSample } from "./support/ComplexitySampling.js";
import { catalogSummary, samplingViolations } from "./support/ComplexityValidation.js";

test("transferencia no reutiliza fuentes ni identificadores de los dos catálogos históricos", () => {
    const existing = [...complexityReferenceCatalog, ...complexityVariantsCatalog];
    const ids = new Set(existing.map(item => item.id));
    const sources = new Set(existing.map(item => item.source));
    assert.equal(catalog.length, 24);
    assert.equal(new Set(catalog.map(item => item.family)).size, 6);
    for (const { id, source, notes, expected, inputs, sizes } of catalog) {
        assert.ok(!ids.has(id) && !sources.has(source), id);
        ids.add(id);
        sources.add(source);
        assert.match(notes, /\S/u);
        assert.ok(sizes.length >= 3);
        for (const scenario of ["best", "worst"]) {
            assert.ok(expected[scenario] && typeof inputs[scenario] === "function", id);
            assert.notStrictEqual(inputs[scenario](sizes[0]), inputs[scenario](sizes[0]), id);
        }
    }
});

test("el oráculo y las mediciones validan cada escenario de transferencia, incluidas las dimensiones aisladas", async () => {
    const previous = JSON.parse(await readFile(
        new URL("./fixtures/complexity-transfer-baseline.json", import.meta.url), "utf8"
    ));
    const results = await evaluateReferenceCatalog(catalog);
    assertCatalogPrecision(results, previous);
    assert.deepEqual(createReferenceBaseline(results), previous);
    const summary = catalogSummary(summarizeQuality(results));
    assert.equal(summary.scenarios.accuracy.denominator, 2 * catalog.length);
    assert.equal(summary.scenarios.accuracy.numerator + summary.partial.length, 2 * catalog.length);
    assert.equal(summary.both.numerator, catalog.length - new Set(summary.partial.map(x => x.id)).size);
    assert.equal(summary.scenarios.counts.unsound, 0);
    assert.equal(summary.scenarios.counts.unverifiable, 0);
    assert.equal(Object.values(summary.families).reduce((n, f) => n + f.theta, 0),
        summary.scenarios.accuracy.numerator);
    let total = 0;
    for (const [index, result] of results.entries()) {
        const entry = catalog[index];
        const axes = entry.domain.dimensions.length > 1 ? ["joint", ...entry.domain.dimensions] : ["joint"];
        for (const item of Object.values(result.scenarios)) {
            assert.deepEqual(item.profiles.map(p => p.name), axes, entry.id);
            for (const profile of item.profiles) {
                assert.deepEqual(profile.measurements.map(x => x.size), entry.sizes, entry.id);
                assert.ok(profile.measurements.every(x => x.status === "returned"), entry.id);
                total += profile.measurements.length;
            }
        }
    }
    assert.equal(summary.measurements, total);
});

test("cada semilla se conserva una vez, pero una fuente repetida no multiplica los aciertos", () => {
    const tasks = samplingPlan(1, 1500);
    for (const [name, distinct] of [["ciclos", 1447], ["recursion", 259]]) {
        const family = tasks.filter(task => task.family === name);
        assert.equal(family.length, distinct);
        assert.equal(new Set(family.map(task => task.program.source)).size, distinct);
        assert.deepEqual(family.flatMap(task => task.seeds).sort((a, b) => a - b),
            Array.from({ length: 1500 }, (_, i) => i + 1));
        assert.ok(family.every(task => task.seeds[0] === task.program.seed));
    }
});

test("el reparto en workers conserva el resultado y las ejecuciones de cada serie", async () => {
    const options = { seed: 2, count: 2 };
    const serial = await differentialSample(options);
    assert.deepEqual(await differentialSample({ ...options, jobs: 2 }), serial);
    for (const group of Object.values(serial)) {
        assert.equal(group.seeds, 2);
        assert.equal(group.distinct * 5 * 7, group.runs.returned + group.runs.exhausted);
        assert.deepEqual(group.failures, []);
        assert.equal(group.errors, 0);
    }
});

test("la campaña rechaza rangos vacíos, semillas truncadas y concurrencia sin límite", async () => {
    for (const [seed, n] of [[0, 4], [1, 0], [1, 10001], [0xffffffff, 2], [1, 0.5], [NaN, 1]]) {
        assert.throws(() => samplingPlan(seed, n), RangeError);
    }
    for (const jobs of [0, 9, 1.5, NaN]) {
        await assert.rejects(differentialSample({ seed: 1, count: 1, jobs }), RangeError);
    }
});

test("un error del analizador conserva las semillas afectadas y no cuenta como contraste", async () => {
    const task = { family: "ciclos", seeds: [15, 81], program: { source: "F(n)\n    retornar (", functionName: "F" } };
    const summary = summarizeSample(await runSample([task]));
    assert.equal(summary.errors, 1);
    assert.equal(summary.seeds, 2);
    assert.equal(summary.distinct, 1);
    assert.equal(summary.checked, 0);
    assert.equal(summary.compared, 0);
    assert.deepEqual(summary.failures[0].seeds, task.seeds);
});

test("contradicciones, pérdidas y falta de evidencia no quedan ocultas tras otros grupos", () => {
    const sample = {
        seeds: [9], claims: 1, checked: 4, findings: [], errors: [],
        inconclusive: [{ code: "exhausted", family: "constante", claim: { direction: "upper" } }]
    };
    const group = summarizeSample([sample]);
    assert.equal(group.checked, 4);
    assert.deepEqual(group.inconclusive, { exhausted: 1 });
    assert.equal(group.examples.exhausted.seed, 9);
    const ok = { pairs: 1, comparisons: 8, findings: [] };
    const data = {
        differential: { ciclos: group, recursion: group },
        metamorphic: {
            reference: ok, adversarial: ok, generated: { ...ok, requested: 2, findings: [{ status: "inconclusive" }] }
        }
    };
    const verify = () => samplingViolations(data, { count: 1, metaCount: 1 });
    assert.deepEqual(verify(), []);
    data.differential.ciclos = summarizeSample([{ ...sample, findings: [{ reason: "too-fast" }], checked: 3 }]);
    assert.match(verify().join(" "), /1 contradicciones/u);
    data.differential.ciclos = { ...group, checked: 0 };
    assert.match(verify().join(" "), /sin contrastes/u);
    data.differential.ciclos = group;
    for (const status of ["loss", "conflict", "changed", "refuted", "different-behavior", "incomplete"]) {
        data.metamorphic.generated.findings = [{ id: "loop-9", rule: "rename-local", status }];
        assert.ok(verify().some(line => line.includes("loop-9/rename-local: " + status)));
    }
    data.metamorphic.generated.findings = [];
    const batch = { ...group, seeds: 100, distinct: 90, withClaims: 72, compared: 72, checked: 288,
        inconclusive: { exhausted: 72 } };
    const coverage = row => samplingViolations({
        differential: { ciclos: row, recursion: batch }, metamorphic: data.metamorphic
    }, { count: 100, metaCount: 1 });
    assert.deepEqual(coverage(batch), []);
    assert.match(coverage({ ...batch, withClaims: 71 }).join(" "), /80 %/u);
    assert.match(coverage({ ...batch, checked: 287 }).join(" "), /80 %/u);
    delete data.metamorphic.reference;
    assert.match(verify().join(" "), /Sin pares ejecutados: reference/u);
});
