// Compara lo que enseña la extensión de un programa si lo lee el compilador en JavaScript y si lo lee `clrs lsp`: el diagrama, el
// informe de complejidad, el costo de cada línea, las inclusiones, y las funciones de los requisitos. También cuánto tarda cada uno.
//
// Uso:
//   node scripts/sdk/compare-views.mjs [--count 100] [--seed 1] [--group mem] [--random familia|todas] [--command ruta/de/clrs]
//
// Usa los programas de referencia, elegidos al azar, o los de las familias de RandomCases.mjs. Sin `--command` usa el `clrs` que haya
// compilado Cargo.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { JAVASCRIPT_GLOBAL_SYMBOLS } from "../../src/semantic/StandardSymbols.js";
import { createRandom, pick } from "../../test/support/RandomPrograms.js";
import { EditorClient } from "./EditorClient.mjs";
import { createReferenceReader, createSdkReader, describeViews } from "./ProgramViews.mjs";
import { nameProgram, RANDOM_FAMILIES } from "./RandomCases.mjs";
import { findDifference } from "./ResultComparison.mjs";

const CHANGED = new RegExp(`Tema\\(|\\b(?:__proto__|${JAVASCRIPT_GLOBAL_SYMBOLS.join("|")})\\b`, "u");
const SDK = fileURLToPath(new URL("../../sdk/", import.meta.url));
const { values: options } = parseArgs({
    options: {
        count: { type: "string", default: "100" }, seed: { type: "string", default: "1" }, group: { type: "string" },
        random: { type: "string" }, command: { type: "string" }, shown: { type: "string", default: "5" }
    }
});
const command = options.command ?? ["release", "debug"].flatMap(profile => ["clrs.exe", "clrs"].map(name => path.join(SDK, "target", profile, name)))
    .find(existsSync);

if (command == null) {
    console.error("Falta compilar el SDK: cargo build --package clrs");
    process.exit(2);
}

const random = createRandom(Number(options.seed));
const programs = options.random == null ? readPrograms() : [];
const client = new EditorClient(command);
const reader = createSdkReader(client);
const views = new Map();
const times = { reference: 0, sdk: 0 };
let shown = 0;
let failures = 0;

await client.start();
for (let index = 0; index < Number(options.count); index += 1) {
    const { id, files } = options.random == null ? pick(random, programs) : createProgram(index);
    let reference;

    client.open(files);
    try {
        reference = await describeViews(files, createReferenceReader(files));
    } catch {
        failures += 1;
        continue;
    }

    const actual = await describeViews(files, reader);

    times.reference += reference.readingTime;
    times.sdk += actual.readingTime;
    for (const name of Object.keys(reference.views)) {
        const difference = findDifference(JSON.stringify(reference.views[name]) ?? "null", JSON.stringify(actual.views[name]) ?? "null");
        const count = views.get(name) ?? { equal: 0, different: 0 };

        views.set(name, count);
        count[difference == null ? "equal" : "different"] += 1;
        if (difference != null && (shown += 1) <= Number(options.shown)) {
            console.log(`\n${id}, ${name}, en ${difference.path}:\n  JavaScript: ${difference.reference}\n  SDK:        ${difference.actual}`);
            console.log(Object.values(files)[0].split("\n").map((line, number) => `  ${String(number + 1).padStart(3)} | ${line}`).join("\n"));
        }
    }
}

const status = await client.stop();

for (const [name, { equal, different }] of views) { console.log(`  ${name.padEnd(12)} ${equal} iguales, ${different} distintos`); }
console.log(`  Leer los programas: ${times.reference.toFixed(0)} ms en JavaScript, ${times.sdk.toFixed(0)} ms con el SDK.`);
if (failures > 0) { console.log(`  En ${failures} programas falló el compilador en JavaScript.`); }
process.exitCode = shown === 0 && status === 0 ? 0 : 1;

function readPrograms() {
    return readdirSync(path.join(SDK, "pruebas/casos"))
        .filter(file => file.endsWith(".jsonl") && (options.group == null || file === `${options.group}.jsonl`))
        .flatMap(file => readFileSync(path.join(SDK, "pruebas/casos", file), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)))
        // Los nombres de JavaScript ya no existen, y los temas son otros: ver `docs/sdk/programas-de-referencia.md`.
        .filter(({ fragment, files }) => fragment !== true && !Object.values(files).some(text => CHANGED.test(text)));
}

function createProgram(index) {
    const families = options.random === "todas" ? Object.keys(RANDOM_FAMILIES) : [options.random];
    const family = families[index % families.length];
    const seed = Number(options.seed) * 100_000 + index;
    const source = RANDOM_FAMILIES[family](seed);

    return { id: `${family} ${seed}`, files: { [`/p/${nameProgram(source)}`]: source } };
}
