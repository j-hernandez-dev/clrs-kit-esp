import test from "node:test";
import assert from "node:assert/strict";

import { complexityOutcomes } from "./fixtures/complexity-outcomes.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { ComplexityCoverageOutcome } from "./support/ComplexityCoverage.js";

test("cada resultado posible de un análisis tiene un programa que lo produce", () => {
    const { LOWER_BOUND, ...expected } = ComplexityCoverageOutcome;

    // Los pisos sin techo se comprueban con quicksort, en el informe.
    assert.ok(LOWER_BOUND);
    assert.deepEqual(
        new Set(complexityOutcomes.map(item => item.expectedOutcome)),
        new Set(Object.values(expected))
    );
    assert.equal(new Set(complexityOutcomes.map(item => item.id)).size, complexityOutcomes.length);
});

for (const item of complexityOutcomes) {
    const { name, expectedOutcome, expectedNotation, expectedCodes } = item;

    test(`${name}: ${expectedOutcome}`, () => {
        const { outcome, notation, report, summary } = analyzeCoverageCase(item);

        assert.equal(outcome, expectedOutcome);

        if (expectedNotation != null) {
            assert.ok(notation.includes(expectedNotation), `${notation}`);
        }

        if (report != null) {
            assert.deepEqual(expectedCodes.filter(code => !summary.unknownCodes.includes(code)), []);
        }
    });
}

test("se clasifica la función pedida aunque otra no termine", () => {
    const { outcome, summary } = analyzeCoverageCase({
        source: [
            "AUXILIAR()",
            "    mientras VERDAD",
            "        escribir 1",
            "TAREA(n)",
            "    para i = 0 hasta n - 1",
            "        escribir i"
        ],
        functionName: "TAREA"
    });

    // Un nombre que empieza con T no pierde su inicial.
    assert.equal(summary.functionName, "TAREA");
    assert.equal(outcome, "exact");
    assert.equal(
        summary.functions.find(({ name }) => name === "AUXILIAR").scenarios.worst.outcome,
        "non-terminating"
    );
});
