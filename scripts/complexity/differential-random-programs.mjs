// Pruebas diferenciales del analizador con programas aleatorios.
//
// Uso:
//   node scripts/complexity/differential-random-programs.mjs [--count 200] [--seed 1] [--family ciclos|recursion|todas]
//
// Genera programas con semillas consecutivas, compara lo que afirma el
// analizador con la ejecución real y muestra cada contradicción con su
// programa. Ver test/support/RandomProgramDifferential.js.
import {
    checkRandomProgram,
    generateRandomProgram,
    generateRandomRecursiveProgram
} from "../../test/support/RandomProgramDifferential.js";

const count = Number(option("--count") ?? 200);
const first = Number(option("--seed") ?? 1);
const family = option("--family") ?? "todas";
const generators = [
    ...(family === "recursion" ? [] : [["ciclos", generateRandomProgram]]),
    ...(family === "ciclos" ? [] : [["recursión", generateRandomRecursiveProgram]])
];
const failures = [];

for (const [label, generate] of generators) {
    let checked = 0;
    let withClaims = 0;
    let failed = 0;

    for (let seed = first; seed < first + count; seed += 1) {
        const program = generate(seed);
        let result;

        try {
            result = await checkRandomProgram(program);
        } catch (error) {
            failures.push({ label, program, findings: [{ reason: `error: ${error.message}` }] });
            failed += 1;
            continue;
        }

        checked += result.checked;
        withClaims += result.claims.length > 0 ? 1 : 0;

        if (result.findings.length > 0) {
            failures.push({ label, ...result });
            failed += 1;
        }
    }

    console.log(
        `${label}: ${count} programas (semillas ${first}–${first + count - 1}) · con afirmaciones contrastables: ${withClaims} · ` +
        `contrastes consistentes: ${checked} · programas con contradicciones: ${failed}`
    );
}

for (const failure of failures) {
    console.log(`\n--- ${failure.label}, semilla ${failure.program.seed}`);
    console.log(failure.program.source);

    for (const finding of failure.findings) {
        const claim = finding.claim == null
            ? ""
            : `${finding.claim.scenario} ${finding.claim.outcome} O(${finding.claim.notation}) [${finding.claim.direction}] · `;

        console.log(`  ${claim}${finding.family ?? ""}: ${finding.reason}`);
    }
}

function option(name) {
    const index = process.argv.indexOf(name);

    return index < 0 ? null : process.argv[index + 1];
}
