// Depura los mismos programas con la 3.0.0 y con `clrs dap`, y dice en qué se distinguen las dos conversaciones.
//
// Uso:
//   node scripts/sdk/compare-debugger.mjs [--count 100] [--seed 1] [--group mem] [--random familia|todas] [--command ruta/de/clrs]
//
// Usa los programas de referencia, elegidos al azar, o los de las familias de RandomCases.mjs. De cada uno se compara todo lo que ve el editor: dónde
// quedan los puntos de interrupción, cada parada con sus llamadas y sus variables, los mensajes y cómo termina. Sin `--command` usa el `clrs` que
// haya compilado Cargo.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { JAVASCRIPT_GLOBAL_SYMBOLS } from "../../src/semantic/StandardSymbols.js";
import { isTestFile } from "../../src/standard-library/testing/TestConventions.js";
import { createRandom } from "../../test/support/RandomPrograms.js";
import { debugWithCommand } from "./DebuggerClient.mjs";
import { debugWithReference } from "./DebuggerReference.mjs";
import { createSession } from "./FollowedPrograms.mjs";
import { nameProgram, RANDOM_FAMILIES } from "./RandomCases.mjs";
import { analyzeReference } from "./ReferenceResults.mjs";
import { findDifference } from "./ResultComparison.mjs";

const SDK = fileURLToPath(new URL("../../sdk/", import.meta.url));
/** Los nombres de JavaScript ya no existen, y los números al azar son otros en cada ejecución. */
const CHANGED = new RegExp(`Aleatorio|\\b(?:__proto__|${JAVASCRIPT_GLOBAL_SYMBOLS.join("|")})\\b`, "u");
const { values: options } = parseArgs({
    options: {
        count: { type: "string", default: "100" }, seed: { type: "string", default: "1" }, group: { type: "string" },
        random: { type: "string" }, command: { type: "string" }, shown: { type: "string", default: "5" }, parallel: { type: "string", default: "4" }
    }
});
const command = options.command ?? ["release", "debug"].flatMap(profile => ["clrs.exe", "clrs"].map(name => path.join(SDK, "target", profile, name)))
    .find(existsSync);

if (command == null) {
    console.error("Falta compilar el SDK: cargo build --package clrs");
    process.exit(2);
}

const random = createRandom(Number(options.seed));
const cases = options.random != null ? createCases() : chooseCases();
const directory = await mkdtemp(path.join(os.tmpdir(), "clrs-depurador-"));
const counts = { equal: 0, different: 0, omitted: 0, stops: 0 };
let next = 0;

try {
    await Promise.all(Array.from({ length: Number(options.parallel) }, async () => {
        while (next < cases.length) {
            const index = next;

            next += 1;
            await compare(cases[index], index);
        }
    }));
} finally {
    await rm(directory, { recursive: true, force: true });
}

console.log(`\n${counts.equal} iguales, ${counts.different} distintas y ${counts.omitted} omitidas, con ${counts.stops} paradas.`);
process.exitCode = counts.different === 0 && counts.equal > 0 ? 0 : 1;

async function compare({ id, session, ...program }, index) {
    const { code } = analyzeReference(program);
    const name = `caso-${index}`;
    const expected = code == null ? null : await debugWithReference(program, code, session, { directory, name });

    if (expected == null) {
        counts.omitted += 1;
        return;
    }

    const folder = path.join(directory, `${name}-sdk`);

    await mkdir(folder);

    const actual = await debugWithCommand(command, program, session, { directory: folder }).catch(error => [{ fallo: error.message }]);
    const difference = findDifference(sortKeys(expected), sortKeys(actual));

    counts.stops += expected.filter(({ event }) => event === "stopped").length;
    counts[difference == null ? "equal" : "different"] += 1;
    if (difference != null && counts.different <= Number(options.shown)) {
        console.log(`\n${id}, en ${difference.path}:\n  3.0.0: ${difference.reference}\n  SDK:   ${difference.actual}\n  ${JSON.stringify(session)}`);
        for (const [file, text] of Object.entries(program.files)) { console.log(`  --- ${file}\n${text.replace(/^/gmu, "  | ")}`); }
    }
}

/** El JSON con las claves en orden: no importa cuál se escribió antes. */
function sortKeys(value) {
    return JSON.stringify(value, (_, own) => own === null || typeof own !== "object" || Array.isArray(own) ? own
        : Object.fromEntries(Object.entries(own).sort(([left], [right]) => left < right ? -1 : 1)));
}

function chooseCases() {
    const programs = readdirSync(path.join(SDK, "pruebas/casos"))
        .filter(file => file.endsWith(".jsonl") && (options.group == null || file === `${options.group}.jsonl`))
        .flatMap(file => readFileSync(path.join(SDK, "pruebas/casos", file), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)))
        .filter(({ fragment, files, run }) => fragment !== true && run != null && isProgram(files));

    return Array.from({ length: Number(options.count) }, () => programs[Math.floor(random() * programs.length)])
        .map(({ id, files, input }) => ({ id, files, input, session: varySession(files) }));
}

function createCases() {
    const families = options.random === "todas" ? Object.keys(RANDOM_FAMILIES).filter(name => name !== "errores") : [options.random];

    return Array.from({ length: Number(options.count) }, (_, index) => {
        const family = families[index % families.length];
        const seed = Number(options.seed) * 100_000 + index;
        const source = RANDOM_FAMILIES[family](seed);
        const files = { [`/p/${nameProgram(source)}`]: source };

        return { id: `${family} ${seed}`, files, session: varySession(files) };
    }).filter(({ files }) => isProgram(files));
}

/** Un archivo de pruebas las ejecuta, y la 3.0.0 lo hacía desde el panel. */
function isProgram(files) {
    return !isTestFile(Object.keys(files)[0]) && !Object.values(files).some(text => CHANGED.test(text));
}

/** Una sesión con puntos también donde no hay instrucciones: el depurador los mueve. */
function varySession(files) {
    const session = createSession(files, random);

    return {
        ...session,
        breakpoints: session.breakpoints.map(point => {
            const lines = files[point.file ?? Object.keys(files)[0]].split("\n").length;

            return random() < 0.4 ? { ...point, line: 1 + Math.floor(random() * (lines + 1)) } : point;
        })
    };
}
