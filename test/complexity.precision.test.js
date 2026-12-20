import assert from "node:assert/strict";
import test from "node:test";

import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { complexityAuditControls } from "./fixtures/complexity-audit-controls.js";
import { assertCatalogPrecision } from "./support/ComplexityPrecisionContract.js";
import { summarizeQuality } from "./support/ComplexityQualityMetrics.js";
import {
    createReferenceBaseline,
    evaluateReferenceEntry,
    REFERENCE_SCENARIOS,
    ReferenceClassification as Kind
} from "./support/ComplexityReferenceEvaluation.js";

const linear = await evaluateReferenceEntry(
    complexityReferenceCatalog.find(entry => entry.id === "array-sum")
);
const previous = createReferenceBaseline([linear]);

test("los perfiles independientes refutan un oráculo de catálogo que sólo coincide en la diagonal", async () => {
    const entry = complexityReferenceCatalog.find(item => item.id === "longest-common-subsequence");
    const result = await evaluateReferenceEntry({
        ...entry,
        id: "control-diagonal",
        source: `LCS(X[], Y[])
    n = Longitud(X)
    c = 0
    para i = 1 hasta n
        para j = 1 hasta n
            c = c + 1
    retornar c`
    });
    for (const item of Object.values(result.scenarios)) {
        assert.equal(item.claim.notation, "O(n^2)");
        const [joint, x, y] = item.profiles;
        assert.deepEqual(item.profiles.map(profile => profile.name), ["joint", "n", "m"]);
        assert.equal(joint.catalogCheck.verdict, "consistent");
        assert.equal(x.catalogCheck.verdict, "contradiction");
        assert.equal(y.catalogCheck.verdict, "contradiction");
        assert.equal(item.catalogCheck.verdict, "contradiction");
        assert.equal(item.claimCheck.verdict, "consistent");
        assert.equal(item.symbolic.relation, "incomparable");
        // El oráculo erróneo no se contabiliza como un fallo del motor.
        assert.equal(item.classification, Kind.UNVERIFIABLE);
    }
    const quality = summarizeQuality([result]);
    assert.equal(quality.scenarios.counts.unverifiable, 2);
    assert.equal(quality.scenarios.counts.unsound, 0);
    assert.equal(quality.cases[0].symbolic.relation, "incomparable");
    assert.throws(() => assertCatalogPrecision([result], { version: 1, entries: {} }), /control-diagonal/u);
});

test("una diferencia de exponente pequeña sigue exigiendo prueba matemática en todos los perfiles", async () => {
    const entry = complexityReferenceCatalog.find(item => item.id === "longest-common-subsequence");
    const result = await evaluateReferenceEntry({
        ...entry, expected: { best: "n^1.005 m^0.995", worst: "n^1.005 m^0.995" }
    });
    for (const item of Object.values(result.scenarios)) {
        assert.equal(item.catalogCheck.verdict, "consistent");
        assert.equal(item.claimCheck.verdict, "consistent");
        assert.equal(item.symbolic.relation, "incomparable");
        assert.equal(item.classification, Kind.UNSOUND);
    }
    assert.equal(summarizeQuality([result]).scenarios.counts.unsound, 2);
    assert.throws(() => assertCatalogPrecision([result], { version: 1, entries: {} }), /incomparable/u);
});

test("una comparación sin prueba queda fuera tanto de Θ como de las refutaciones", async () => {
    const entry = complexityReferenceCatalog.find(item => item.id === "array-sum");
    const result = await evaluateReferenceEntry({
        ...entry,
        expected: { best: "2^(lg n)", worst: "2^(lg n)" }
    });
    for (const item of Object.values(result.scenarios)) {
        assert.equal(item.catalogCheck.verdict, "consistent");
        assert.equal(item.symbolic.relation, "unverified");
        assert.equal(item.classification, Kind.UNVERIFIABLE);
    }
    assert.equal(summarizeQuality([result]).scenarios.counts.unverifiable, 2);
    assert.throws(() => assertCatalogPrecision([result], previous), /no verificable/u);
});

test("el contrato no acepta evidencia incompleta ni convierte una cota en Θ", () => {
    assertCatalogPrecision([linear], previous);
    const { worst } = linear.scenarios;
    for (const change of [
        { catalogCheck: { verdict: "unverifiable" } },
        { claimCheck: { verdict: "contradiction" } },
        { symbolic: { comparison: null } },
        { claim: { ...worst.claim, conditions: ["n > 0"] } },
        { claim: { ...worst.claim, boundKind: "upper" } },
        { claim: { ...worst.claim, confidence: "unknown" } }
    ]) {
        const scenarios = { ...linear.scenarios, worst: { ...worst, ...change } };
        assert.throws(() => assertCatalogPrecision([{ ...linear, scenarios }], previous), /array-sum\/worst/u);
    }
    assert.throws(() => assertCatalogPrecision([], previous), /entrada eliminada/u);
    assert.throws(() => assertCatalogPrecision([linear, linear], previous), /repetido/u);
    assert.throws(() => assertCatalogPrecision([{ ...linear, knownUnsound: {} }], previous), /excepciones/u);
});

test("conservar el total de aciertos no oculta perder Θ en un escenario", () => {
    const { worst } = linear.scenarios;
    const ceiling = {
        ...worst,
        classification: Kind.UPPER_TIGHT,
        claim: { ...worst.claim, outcome: "upper-bound", confidence: "upper-bound", boundKind: "upper" }
    };
    const partial = { ...linear, scenarios: { ...linear.scenarios, worst: ceiling } };
    const before = createReferenceBaseline([linear, { ...partial, id: "otra" }]);
    const after = [partial, { ...linear, id: "otra" }];
    assert.deepEqual(createReferenceBaseline(after).summary, before.summary);
    assert.throws(() => assertCatalogPrecision(after, before), /array-sum\/worst.*se perdió Θ/u);
    assert.doesNotThrow(() => assertCatalogPrecision([linear], createReferenceBaseline([partial])));
});

for (const { entry, observed } of complexityAuditControls) {
    const { id, targetBlock, expected: { best: order } } = entry;
    test(`control de auditoría: no certificar un orden falso en ${id}`, async t => {
        const result = await evaluateReferenceEntry(entry);
        const baseline = { version: 1, entries: {} };
        const rejected = [];
        for (const scenario of REFERENCE_SCENARIOS) {
            const item = result.scenarios[scenario];
            assert.equal(item.catalogCheck.verdict, "consistent", id);
            if (targetBlock <= 10) {
                assert.equal(item.claim.outcome, "exact");
                assert.equal(item.claim.notation, "O(" + order + ")");
                assert.equal(item.claimCheck.verdict, "consistent");
            }
            if (item.classification === Kind.UNSOUND) {
                assert.equal(item.claim.outcome, "exact");
                assert.equal(item.claim.notation, observed);
                assert.equal(item.claimCheck.verdict, "contradiction");
                rejected.push(scenario);
            }
        }
        if (rejected.length > 0) {
            assert.throws(() => assertCatalogPrecision([result], baseline), /esperado Θ/u);
            t.diagnostic(`Bloque ${targetBlock} pendiente: ${id} (${rejected.join(", ")}), ${observed} rechazado; objetivo Θ(${order}).`);
        } else {
            assertCatalogPrecision([result], baseline);
            t.diagnostic(`${id}: control sin contradicción, objetivo Θ(${order}).`);
        }
    });
}
