// Pruebas diferenciales del analizador con programas aleatorios.
//
// Uso:
//   node scripts/complexity/differential-random-programs.mjs [--count 200] [--seed 1]
//       [--family ciclos|recursion|extremos|biblioteca|memoria|todas]
//
// Genera programas con semillas consecutivas, compara lo que afirma el
// analizador con la ejecución real y muestra cada contradicción con su
// programa:
//
// - `ciclos` y `recursion`: ninguna entrada cuesta más que el techo del peor
//   caso ni menos que el piso del mejor (test/support/RandomProgramDifferential.js);
// - `extremos`: además, alguna entrada los alcanza. Programas con auxiliares,
//   parámetros reasignados, recursiones que cambian sus datos de nivel a nivel y
//   trabajo que sólo existe en las primeras vueltas o en los últimos niveles
//   (test/support/ExtremeCases.js y RandomCallPrograms.js);
// - `biblioteca`: como los dos primeros, con cadenas, arreglos, funciones que se
//   pasan a otras y errores (test/support/RandomLibraryPrograms.js);
// - `memoria`: lo mismo que `extremos`, con punteros, estructuras, métodos y bloques que se
//   liberan solos (test/support/RandomMemoryPrograms.js).
import { ARRAY_INPUTS, contrastExtremes, PAIR_INPUTS } from "../../test/support/ExtremeCases.js";
import {
    generateArgumentProgram,
    generateArrayCallProgram,
    generateFinalLevelProgram,
    generateLevelProgram,
    generateSharedArrayProgram,
    generateSizeCallProgram
} from "../../test/support/RandomCallPrograms.js";
import { contrastLibraryProgram, LIBRARY_FAMILIES } from "../../test/support/RandomLibraryPrograms.js";
import { contrastMemoryProgram, MEMORY_FAMILIES } from "../../test/support/RandomMemoryPrograms.js";
import {
    checkRandomProgram,
    generateRandomProgram,
    generateRandomRecursiveProgram
} from "../../test/support/RandomProgramDifferential.js";

const FAMILIES = {
    ciclos: [
        ["ciclos", generateRandomProgram, checkRandomProgram]
    ],
    recursion: [
        ["recursión", generateRandomRecursiveProgram, checkRandomProgram]
    ],
    extremos: [
        ["auxiliares sobre un arreglo", generateArrayCallProgram, extremes(ARRAY_INPUTS)],
        ["segundos nombres de un arreglo", generateSharedArrayProgram, extremes(ARRAY_INPUTS)],
        ["parámetros que cambian", generateSizeCallProgram, extremes(PAIR_INPUTS)],
        ["niveles sobre un arreglo", seed => generateLevelProgram(seed, "array"), extremes(ARRAY_INPUTS)],
        ["niveles con dos medidas", seed => generateLevelProgram(seed, "sizes"), extremes(PAIR_INPUTS)],
        ["primeras vueltas y últimos niveles", generateFinalLevelProgram, extremes(PAIR_INPUTS)],
        ["argumentos de toda clase", generateArgumentProgram, extremes(PAIR_INPUTS)]
    ],
    biblioteca: LIBRARY_FAMILIES.map(family => [family.name, family.generate, program => contrastLibraryProgram(family, program)]),
    memoria: MEMORY_FAMILIES.map(family => [family.name, family.generate, program => contrastMemoryProgram(family, program)])
};

const count = Number(option("--count") ?? 200);
const first = Number(option("--seed") ?? 1);
const family = option("--family") ?? "todas";
const selected = family === "todas" ? Object.values(FAMILIES).flat() : FAMILIES[family];

if (selected == null) {
    console.error(`Familia desconocida: ${family}. Usa ${Object.keys(FAMILIES).join(", ")} o todas.`);
    process.exit(2);
}

const failures = [];

for (const [label, generate, check] of selected) {
    const sources = new Set();
    let checked = 0;
    let withClaims = 0;
    let failed = 0;
    let errors = 0;
    const inconclusive = new Map();

    for (let seed = first; seed < first + count; seed += 1) {
        const program = generate(seed);
        let result;

        sources.add(program.source);

        try {
            result = await check(program);
        } catch (error) {
            failures.push({ label, program, reasons: [`error: ${error.message}`] });
            errors += 1;
            continue;
        }

        checked += result.checked;
        withClaims += result.checked > 0 || result.claims?.length > 0 ? 1 : 0;

        for (const { code } of result.inconclusive ?? []) {
            inconclusive.set(code, (inconclusive.get(code) ?? 0) + 1);
        }

        if (result.errors?.length > 0) {
            errors += 1;
            failures.push({
                label, program,
                reasons: result.errors.map(({ family: input, size, reason }) =>
                    `${input}: error de ejecución en tamaño ${size}: ${reason}`)
            });
        }

        if (result.findings.length > 0) {
            failed += 1;
            failures.push({ label, program, reasons: result.findings.map(describeFinding) });
        }
    }

    console.log(
        `${label}: ${count} semillas (${first}–${first + count - 1}) · fuentes distintas: ${sources.size} · ` +
        `con afirmaciones: ${withClaims} · contrastes: ${checked} · programas con contradicciones: ${failed} · ` +
        `programas con errores: ${errors}`
    );

    for (const [reason, total] of inconclusive) {
        console.log(`  inconclusos por ${reason}: ${total}`);
    }
}

if (failures.length > 0) {
    process.exitCode = 1;
}

for (const { label, program, reasons } of failures) {
    console.log(`\n--- ${label}, semilla ${program.seed}\n${program.source}`);
    reasons.forEach(reason => console.log(`  ${reason}`));
}

function extremes(plan) {
    return program => contrastExtremes(program.source, plan);
}

function describeFinding(finding) {
    if (typeof finding === "string") {
        return finding;
    }

    const { claim } = finding;

    return `${claim.scenario} ${claim.outcome} O(${claim.notation}) [${claim.direction}] · ` +
        `${finding.family}: ${finding.reason}`;
}

function option(name) {
    const index = process.argv.indexOf(name);

    return index < 0 ? null : process.argv[index + 1];
}
