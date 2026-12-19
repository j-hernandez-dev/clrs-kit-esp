import assert from "node:assert/strict";
import { REFERENCE_SCENARIOS, ReferenceClassification as Kind } from "./ComplexityReferenceEvaluation.js";

// Dirección de la comparación «orden afirmado frente al esperado».
const compatible = {
    [Kind.THETA]:       { outcome: "exact",       comparisons: [0] },
    [Kind.UPPER_TIGHT]: { outcome: "upper-bound", comparisons: [0] },
    [Kind.UPPER_LOOSE]: { outcome: "upper-bound", comparisons: [1] },
    [Kind.LOWER]:       { outcome: "lower-bound", comparisons: [-1, 0] },
    [Kind.CONDITIONAL]: { outcome: "conditional", comparisons: [0, 1] }
};

// El mismo control protege las pruebas y --write-baseline. La instantánea
// describe el motor; nunca es la fuente del orden matemático esperado.
export function assertCatalogPrecision(results, previous) {
    assert.equal(previous.version, 1, "Versión de línea base no admitida");
    const seen = new Set();

    for (const { id, knownUnsound, scenarios } of results) {
        assert.ok(!seen.has(id), `${id}: identificador repetido`);
        seen.add(id);
        assert.ok(knownUnsound == null, `${id}: no se permiten excepciones de solidez`);

        for (const scenario of REFERENCE_SCENARIOS) {
            const item = scenarios[scenario];
            const { claim, classification, catalogCheck, claimCheck, symbolic } = item;
            const label = `${id}/${scenario}: esperado Θ(${item.expected}), recibido ${claim.outcome} ${claim.notation}`;
            assert.equal(catalogCheck.verdict, "consistent", `${label}. ${catalogCheck.reason ?? ""}`);
            const detail = claimCheck.reason ?? symbolic.reason ?? symbolic.relation;
            assert.notEqual(classification, Kind.UNSOUND, `${label}: ${detail}`);
            assert.notEqual(classification, Kind.UNVERIFIABLE, `${label}: comparación no verificable (${detail})`);

            if (classification === Kind.UNKNOWN) {
                // Una terminación condicionada puede no tener orden publicable.
                assert.ok(["unknown", "conditional"].includes(claim.outcome), label);
                assert.equal(claimCheck.verdict, "not-applicable", label);
            } else {
                const rule = compatible[classification];
                assert.ok(rule, label);
                assert.equal(claim.outcome, rule.outcome, label);
                assert.equal(claimCheck.verdict, "consistent", label);
                assert.ok(rule.comparisons.includes(symbolic.comparison), label);
            }

            if (classification === Kind.THETA) {
                assert.equal(claim.confidence, "exact", label);
                assert.equal(claim.boundKind, "tight", label);
                assert.equal(claim.conditions.length, 0, label);
            }

            // Comparar por algoritmo y escenario: una ganancia en otro no
            // compensa una pérdida. Una retirada por solidez requiere revisión.
            const before = previous.entries[id]?.[scenario]?.classification;
            if (before === Kind.THETA) {
                assert.equal(classification, Kind.THETA, `${label}: se perdió Θ`);
            }
            if ([Kind.UPPER_TIGHT, Kind.UPPER_LOOSE, Kind.LOWER].includes(before)) {
                const tightened = before === Kind.UPPER_LOOSE && classification === Kind.UPPER_TIGHT;
                assert.ok(
                    classification === before || classification === Kind.THETA || tightened,
                    `${label}: se perdió o cambió la dirección de la cota`
                );
            }
        }
    }

    for (const id of Object.keys(previous.entries)) {
        assert.ok(seen.has(id), `${id}: entrada eliminada de la línea base`);
    }
}
