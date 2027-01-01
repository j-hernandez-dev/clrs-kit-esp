import assert from "node:assert/strict";
import test from "node:test";

import { contrastLibraryProgram, LIBRARY_FAMILIES } from "./support/RandomLibraryPrograms.js";

// Lo que se afirma del costo de un programa que usa la biblioteca estándar, contra lo que ocurre al ejecutarlo. Para explorar más
// semillas, usa `node scripts/complexity/differential-random-programs.mjs --family biblioteca`.

for (const family of LIBRARY_FAMILIES) {
    test(`programas al azar: ${family.title}`, async () => {
        const programs = Array.from({ length: family.count }, (_, index) => family.generate(index + 1));
        let checked = 0;

        assert.ok(new Set(programs.map(({ source }) => source)).size >= family.count * 0.8, "Casi todos distintos.");

        for (const program of programs) {
            const result = await contrastLibraryProgram(family, program);

            checked += result.checked;
            assert.deepEqual(result.findings, [], `Semilla ${program.seed}: ${result.text}\n${program.source}`);
        }

        assert.ok(checked >= family.count / 2, `Sólo ${checked} contrastes en ${family.count} programas.`);
    });
}
