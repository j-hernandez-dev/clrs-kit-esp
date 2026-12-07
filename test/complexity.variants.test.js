import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { complexityVariantsCatalog } from "./fixtures/complexity-variants-catalog.js";
import {
    createReferenceBaseline,
    evaluateReferenceCatalog,
    REFERENCE_SCENARIOS,
    ReferenceClassification
} from "./support/ComplexityReferenceEvaluation.js";
import {
    compareVariantsWithOriginals,
    formatVariantComparison
} from "./support/ComplexityVariantsComparison.js";

const BASELINE_URL = new URL(
    "./fixtures/complexity-variants-baseline.json",
    import.meta.url
);
const REFERENCE_BASELINE_URL = new URL(
    "./fixtures/complexity-reference-baseline.json",
    import.meta.url
);
const UPDATE_HINT =
    "Si el cambio es intencional, ejecuta " +
    "`node scripts/complexity/report-variants-catalog.mjs --write-baseline` y revisa el diff.";

// Igual que el catálogo de referencia: evaluar al cargar el módulo.
const results = await evaluateReferenceCatalog(complexityVariantsCatalog);

test("cada variante reescribe un algoritmo del catálogo con el mismo orden", () => {
    const identifiers = new Set();

    for (const entry of complexityVariantsCatalog) {
        const original = complexityReferenceCatalog.find(item =>
            item.id === entry.variantOf
        );

        assert.equal(identifiers.has(entry.id), false, `${entry.id} repetido.`);
        identifiers.add(entry.id);
        assert.ok(original != null, `${entry.id}: no existe ${entry.variantOf}.`);
        assert.deepEqual(entry.expected, original.expected, entry.id);
        assert.notEqual(entry.source, original.source, `${entry.id}: no reescribe nada.`);
    }
});

test("el oráculo empírico confirma el orden de cada variante", () => {
    for (const result of results) {
        for (const scenario of REFERENCE_SCENARIOS) {
            const item = result.scenarios[scenario];

            assert.equal(
                item.catalogCheck.verdict,
                "consistent",
                `${result.id}/${scenario}: Θ(${item.expected}) no explica la medición. ` +
                `Pasos: ${item.measurements.map(measurement => measurement.steps).join(", ")}`
            );
        }
    }
});

test("el analizador no afirma nada falso sobre las variantes", () => {
    for (const result of results) {
        for (const scenario of REFERENCE_SCENARIOS) {
            const item = result.scenarios[scenario];

            assert.notEqual(
                item.classification,
                ReferenceClassification.UNSOUND,
                `${result.id}/${scenario}: esperado Θ(${item.expected}), ` +
                `analizador ${item.claim.outcome} ${item.claim.notation}. ${item.claimCheck.reason ?? ""}`
            );
        }
    }
});

test("las variantes conservan la línea base registrada", async t => {
    const expected = JSON.parse(await readFile(BASELINE_URL, "utf8"));
    const reference = JSON.parse(await readFile(REFERENCE_BASELINE_URL, "utf8"));
    const actual = createReferenceBaseline(results);

    t.diagnostic(
        formatVariantComparison(
            compareVariantsWithOriginals(complexityVariantsCatalog, results, reference)
        ).split("\n").slice(0, 2).join("\n")
    );

    for (const [id, scenarios] of Object.entries(actual.entries)) {
        assert.deepEqual(scenarios, expected.entries[id], `${id}: el resultado cambió. ${UPDATE_HINT}`);
    }

    assert.deepEqual(actual.summary, expected.summary, UPDATE_HINT);
});
