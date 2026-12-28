import test from "node:test";
import assert from "node:assert/strict";

import { complexitySoundnessCatalog } from "./fixtures/complexity-soundness-catalog.js";
import { ARRAY_INPUTS, contrastExtremes, MATRIX_INPUTS, PAIR_INPUTS, SIZE_INPUTS } from "./support/ExtremeCases.js";
import {
    generateArgumentProgram,
    generateArrayCallProgram,
    generateFinalLevelProgram,
    generateLevelProgram,
    generateSharedArrayProgram,
    generateSizeCallProgram
} from "./support/RandomCallPrograms.js";

// El peor y el mejor caso, medidos: que ninguna entrada los contradiga y que
// alguna los alcance. Para explorar más semillas, usa
// `node scripts/complexity/differential-random-programs.mjs --family extremos`.

const PLANS = { n: SIZE_INPUTS, nm: PAIR_INPUTS, array: ARRAY_INPUTS, matrix: MATRIX_INPUTS };

for (const [family, programs] of Map.groupBy(complexitySoundnessCatalog, item => item.family)) {
    test(family, async t => {
        for (const { name, input, expected, source } of programs) {
            await t.test(name, async () => {
                const { text, findings } = await contrastExtremes(source, PLANS[input]);

                assert.equal(text, expected);
                assert.deepEqual(findings, []);
            });
        }
    });
}

const seeds = count => Array.from({ length: count }, (_, index) => index + 1);

for (const { title, count, generate, plan } of [
    {
        title: "programas al azar con auxiliares que comparten un arreglo",
        count: 40, generate: generateArrayCallProgram, plan: ARRAY_INPUTS
    },
    {
        title: "programas al azar que escriben en un arreglo con un nombre y lo leen con otro",
        count: 50, generate: generateSharedArrayProgram, plan: ARRAY_INPUTS
    },
    {
        title: "programas al azar que cambian sus parámetros y llaman a recursiones de dos medidas",
        count: 24, generate: generateSizeCallProgram, plan: PAIR_INPUTS
    },
    {
        title: "recursiones al azar sobre un arreglo cuyo dato cambia de nivel a nivel",
        count: 40, generate: seed => generateLevelProgram(seed, "array"), plan: ARRAY_INPUTS
    },
    {
        title: "recursiones al azar cuyo segundo parámetro cambia de nivel a nivel",
        count: 40, generate: seed => generateLevelProgram(seed, "sizes"), plan: PAIR_INPUTS
    },
    {
        title: "programas al azar que trabajan en las primeras vueltas o en los últimos niveles",
        count: 60, generate: generateFinalLevelProgram, plan: PAIR_INPUTS
    },
    {
        title: "auxiliares al azar que reciben toda clase de argumentos",
        count: 60, generate: generateArgumentProgram, plan: PAIR_INPUTS
    }
]) {
    test(title, async () => {
        const programs = seeds(count).map(generate);
        let checked = 0;

        assert.ok(new Set(programs.map(({ source }) => source)).size >= count * 0.8, "Casi todos distintos.");

        for (const { seed, source } of programs) {
            const result = await contrastExtremes(source, plan);

            checked += result.checked;
            assert.deepEqual(result.findings, [], `Semilla ${seed}: ${result.text}\n${source}`);
        }

        assert.ok(checked >= count, `Sólo ${checked} contrastes en ${count} programas.`);
    });
}
