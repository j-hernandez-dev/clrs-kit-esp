// Pruebas diferenciales del analizador con programas aleatorios.
//
// Uso:
//   node scripts/complexity/differential-random-programs.mjs [--count 200] [--seed 1]
//
// Genera programas con semillas consecutivas, compara lo que afirma el
// analizador con la ejecución real y muestra cada contradicción con su
// programa. Ver test/support/RandomProgramDifferential.js.
import {
    checkRandomProgram,
    generateRandomProgram
} from "../../test/support/RandomProgramDifferential.js";

const count = Number(option("--count") ?? 200);
const first = Number(option("--seed") ?? 1);
let checked = 0;
let withClaims = 0;
const failures = [];

for (let seed = first; seed < first + count; seed += 1) {
    const program = generateRandomProgram(seed);
    let result;

    try {
        result = await checkRandomProgram(program);
    } catch (error) {
        failures.push({ program, findings: [{ reason: `error: ${error.message}` }] });
        continue;
    }

    checked += result.checked;
    withClaims += result.claims.length > 0 ? 1 : 0;

    if (result.findings.length > 0) {
        failures.push(result);
    }
}

console.log(
    `Programas: ${count} (semillas ${first}–${first + count - 1}) · con afirmaciones contrastables: ${withClaims} · ` +
    `contrastes consistentes: ${checked} · programas con contradicciones: ${failures.length}`
);

for (const failure of failures) {
    console.log(`\n--- semilla ${failure.program.seed}`);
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
