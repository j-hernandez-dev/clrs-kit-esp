import test, { before } from "node:test";
import assert from "node:assert/strict";

import {
    checkRandomProgram,
    DIFFERENTIAL_INPUTS,
    generateRandomProgram,
    generateRandomRecursiveProgram
} from "./support/RandomProgramDifferential.js";

// Semillas fijas: el resultado es reproducible. Para explorar más, usa
// `node scripts/complexity/differential-random-programs.mjs --count 1000`.
const SEEDS = Array.from({ length: 80 }, (_, index) => index + 1);
const RECURSIVE_SEEDS = Array.from({ length: 40 }, (_, index) => index + 1);
const results = [];
const recursive = [];

before(async () => {
    for (const seed of SEEDS) {
        results.push(await checkRandomProgram(generateRandomProgram(seed)));
    }

    for (const seed of RECURSIVE_SEEDS) {
        recursive.push(await checkRandomProgram(generateRandomRecursiveProgram(seed)));
    }
});

test("el generador produce programas distintos y analizables", () => {
    const sources = new Set(results.map(result => result.program.source));

    assert.ok(sources.size >= SEEDS.length * 0.9, `${sources.size} programas distintos.`);
    assert.ok(
        results.filter(result => result.claims.length > 0).length >= SEEDS.length * 0.8,
        "La mayoría de los programas deben tener afirmaciones contrastables."
    );
});

test("las recursiones aleatorias tienen afirmaciones contrastables", () => {
    assert.ok(
        recursive.filter(result => result.claims.length > 0).length >= RECURSIVE_SEEDS.length * 0.8,
        "La mayoría de las recursiones deben tener afirmaciones contrastables."
    );
});

test("ningún programa aleatorio contradice lo que afirma el analizador", () => {
    for (const result of [...results, ...recursive]) {
        assert.deepEqual(result.errors, [], `Error de ejecución en la semilla ${result.program.seed}`);
        assert.equal(result.checked + result.inconclusive.length + result.findings.length,
            result.claims.length * DIFFERENTIAL_INPUTS.length);
        assert.deepEqual(
            result.findings.map(finding =>
                `${finding.claim?.scenario ?? ""} ${finding.claim?.notation ?? ""} · ${finding.family}: ${finding.reason}`
            ),
            [],
            `Semilla ${result.program.seed}:\n${result.program.source}`
        );
    }
});

test("el muestreo contrasta familias reales y no suma abstenciones a los aciertos", () => {
    for (const group of [results, recursive]) {
        const attempted = group.reduce((sum, row) => sum + row.claims.length * DIFFERENTIAL_INPUTS.length, 0);
        const checked = group.reduce((sum, row) => sum + row.checked, 0);
        assert.ok(checked >= attempted * 0.8, `Sólo ${checked} de ${attempted} contrastes completos.`);
    }
    const trial = results.find(row => row.program.seed === 37);
    assert.ok(trial.inconclusive.some(item => item.code === "unstable-growth"));
});
