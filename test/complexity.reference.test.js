import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import {
    compareAsymptoticGrowth,
    parseAsymptoticNotation,
    tryParseAsymptoticNotation
} from "./support/AsymptoticNotation.js";
import {
    createReferenceBaseline,
    evaluateReferenceCatalog,
    formatReferenceDashboard,
    REFERENCE_SCENARIOS,
    ReferenceClassification
} from "./support/ComplexityReferenceEvaluation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";

const BASELINE_URL = new URL(
    "./fixtures/complexity-reference-baseline.json",
    import.meta.url
);
const UPDATE_HINT =
    "Si el cambio es intencional, ejecuta " +
    "`npm run report:complexity-reference -- --write-baseline` y revisa el diff de la línea base.";

// La evaluación se hace al cargar el módulo, fuera del contexto asíncrono de
// node:test: ejecuta miles de awaits del runtime y así tarda la mitad.
const results = await evaluateReferenceCatalog(complexityReferenceCatalog);

test("el catálogo de referencia está bien formado", () => {
    const identifiers = new Set();

    assert.ok(
        complexityReferenceCatalog.length >= 70,
        "El catálogo debe cubrir al menos 70 algoritmos."
    );

    for (const entry of complexityReferenceCatalog) {
        assert.match(entry.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
        assert.equal(identifiers.has(entry.id), false, `${entry.id} repetido.`);
        identifiers.add(entry.id);
        assert.match(entry.name, /\S/u);
        assert.match(entry.functionName ?? "", /^[A-Z_][A-Z0-9_]*$/u, entry.id);
        assert.ok(Number.isInteger(entry.targetBlock), entry.id);
        assert.ok(entry.targetBlock >= 0 && entry.targetBlock <= 10, entry.id);
        assert.ok(entry.sizes.length >= 3, `${entry.id}: mide al menos tres tamaños.`);
        assert.deepEqual(
            [...entry.sizes].sort((left, right) => left - right),
            [...entry.sizes],
            `${entry.id}: los tamaños deben ser crecientes.`
        );

        for (const scenario of REFERENCE_SCENARIOS) {
            assert.equal(typeof entry.inputs[scenario], "function", entry.id);
            assert.ok(
                tryParseAsymptoticNotation(entry.expected[scenario]) != null,
                `${entry.id}: orden esperado ilegible.`
            );
        }

        if (entry.knownUnsound != null) {
            assert.ok(entry.knownUnsound.scenarios.length > 0, entry.id);
            assert.ok(
                entry.knownUnsound.scenarios.every(scenario =>
                    REFERENCE_SCENARIOS.includes(scenario)
                ),
                entry.id
            );
            assert.ok(Number.isInteger(entry.knownUnsound.block), entry.id);
            assert.match(entry.knownUnsound.reason, /\S/u);
        }
    }
});

test("la notación asintótica distingue órdenes cercanos y rechaza lo no evaluable", () => {
    const byN = size => ({ n: size });
    const compare = (left, right) =>
        compareAsymptoticGrowth(
            parseAsymptoticNotation(left),
            parseAsymptoticNotation(right),
            byN
        ).comparison;

    assert.equal(compare("O(n log n)", "n"), 1);
    assert.equal(compare("log log n", "1"), 1);
    assert.equal(compare("(log n)^2", "log n"), 1);
    assert.equal(compare("3 n + 7", "n"), 0);
    assert.equal(compare("n^2 + n log n", "n^2"), 0);
    assert.equal(compare("1.618034^n", "2^n"), -1);
    assert.equal(compare("n n!", "n!"), 1);
    assert.equal(compare("n^0.5", "√n"), 0);
    assert.equal(tryParseAsymptoticNotation("O(?)"), null);
    assert.equal(tryParseAsymptoticNotation("O(LONG(A))"), null);
    assert.equal(
        compareAsymptoticGrowth(
            parseAsymptoticNotation("n^2 log k"),
            parseAsymptoticNotation("n^2 log n"),
            byN
        ).comparison,
        null,
        "Una variable sin valor vuelve la comparación no verificable."
    );
});

test("el oráculo cuenta pasos reales y detecta crecimiento incompatible", async () => {
    const insertion = complexityReferenceCatalog.find(entry =>
        entry.id === "insertion-sort"
    );
    const compiled = await compileMeasuredFunction(
        insertion.source,
        insertion.functionName
    );
    const sorted = await compiled.invoke([[3, 1, 2]]);
    const best = await measureSteps(compiled, {
        sizes: insertion.sizes,
        input: insertion.inputs.best
    });
    const worst = await measureSteps(compiled, {
        sizes: insertion.sizes,
        input: insertion.inputs.worst
    });
    const growth = (measurements, notation, direction) =>
        checkGrowth({
            measurements,
            notation: parseAsymptoticNotation(notation),
            variables: insertion.variables,
            direction
        }).verdict;

    assert.equal(sorted.status, "returned");
    assert.deepEqual(sorted.value, [1, 2, 3]);
    assert.equal(growth(best, "n", "tight"), "consistent");
    assert.equal(growth(worst, "n^2", "tight"), "consistent");
    // Contraejemplos: una cota superior lineal no explica el peor caso y una
    // cota inferior cuadrática no se cumple en el mejor caso.
    assert.equal(growth(worst, "n", "upper"), "contradiction");
    assert.equal(growth(best, "n^2", "lower"), "contradiction");

    const loop = await compileMeasuredFunction(
        ["INFINITO()", "    mientras VERDAD", "        escribir 1"],
        "INFINITO"
    );
    const exhausted = await loop.invoke([], { budget: 1000 });

    assert.equal(exhausted.status, "exhausted");
    assert.equal(exhausted.steps, 1001);
});

test("el oráculo empírico confirma el orden esperado de cada entrada", () => {
    for (const result of results) {
        for (const scenario of REFERENCE_SCENARIOS) {
            const item = result.scenarios[scenario];
            const failed = item.measurements.find(measurement =>
                measurement.status !== "returned"
            );

            assert.equal(
                failed,
                undefined,
                `${result.id}/${scenario}: la ejecución con tamaño ${failed?.size} terminó con ` +
                `${failed?.status} ${failed?.error?.message ?? ""}`
            );
            assert.equal(
                item.catalogCheck.verdict,
                "consistent",
                `${result.id}/${scenario}: Θ(${item.expected}) no explica la medición. ` +
                `${item.catalogCheck.reason ?? ""} Pasos: ` +
                item.measurements.map(measurement => measurement.steps).join(", ")
            );
        }
    }
});

test("el analizador no afirma nada falso fuera de los casos conocidos", () => {
    for (const result of results) {
        for (const scenario of REFERENCE_SCENARIOS) {
            const item = result.scenarios[scenario];
            const known =
                result.knownUnsound?.scenarios.includes(scenario) === true;
            const description =
                `${result.id}/${scenario}: esperado Θ(${item.expected}), ` +
                `analizador ${item.claim.outcome} ${item.claim.notation}. ` +
                `${item.claimCheck.reason ?? ""}`;

            if (known) {
                assert.equal(
                    item.classification,
                    ReferenceClassification.UNSOUND,
                    `${description} Ya no es una afirmación falsa: elimina ` +
                    "knownUnsound de la entrada y actualiza la línea base."
                );
                continue;
            }

            assert.notEqual(
                item.classification,
                ReferenceClassification.UNSOUND,
                `Afirmación falsa nueva. ${description}`
            );
        }
    }
});

test("el analizador conserva la línea base registrada del catálogo", async t => {
    const expected = JSON.parse(await readFile(BASELINE_URL, "utf8"));
    const actual = createReferenceBaseline(results);

    t.diagnostic(
        formatReferenceDashboard(results)
            .split("\n")
            .slice(0, 13)
            .join("\n")
    );

    assert.deepEqual(
        Object.keys(actual.entries),
        Object.keys(expected.entries),
        `Las entradas de la línea base no coinciden con el catálogo. ${UPDATE_HINT}`
    );

    for (const [id, scenarios] of Object.entries(actual.entries)) {
        assert.deepEqual(
            scenarios,
            expected.entries[id],
            `${id}: el resultado del analizador cambió. ${UPDATE_HINT}`
        );
    }

    assert.deepEqual(actual.summary, expected.summary, UPDATE_HINT);
});
