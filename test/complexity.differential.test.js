import test from "node:test";
import assert from "node:assert/strict";

import {
    checkRandomProgram,
    generateRandomProgram
} from "./support/RandomProgramDifferential.js";

// Semillas fijas: el resultado es reproducible. Para explorar más, usa
// `node scripts/complexity/differential-random-programs.mjs --count 1000`.
const SEEDS = Array.from({ length: 80 }, (_, index) => index + 1);
const results = [];

for (const seed of SEEDS) {
    results.push(await checkRandomProgram(generateRandomProgram(seed)));
}

test("el generador produce programas distintos y analizables", () => {
    const sources = new Set(results.map(result => result.program.source));

    assert.ok(sources.size >= SEEDS.length * 0.9, `${sources.size} programas distintos.`);
    assert.ok(
        results.filter(result => result.claims.length > 0).length >= SEEDS.length * 0.8,
        "La mayoría de los programas deben tener afirmaciones contrastables."
    );
});

test("ningún programa aleatorio contradice lo que afirma el analizador", () => {
    for (const result of results) {
        assert.deepEqual(
            result.findings.map(finding =>
                `${finding.claim?.scenario ?? ""} ${finding.claim?.notation ?? ""} · ${finding.family}: ${finding.reason}`
            ),
            [],
            `Semilla ${result.program.seed}:\n${result.program.source}`
        );
    }
});
