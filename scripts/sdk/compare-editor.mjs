// Pregunta lo mismo al editor de la 3.0.0 y a `clrs lsp`, y dice en qué se distinguen sus respuestas.
//
// Uso:
//   node scripts/sdk/compare-editor.mjs [--count 100] [--seed 1] [--group mem] [--random familia|todas] [--broken] [--command ruta/de/clrs]
//
// Usa los programas de referencia, elegidos al azar, o los de las familias de RandomCases.mjs, y pregunta en lugares al azar de cada uno. Con `--broken` les quita un trozo,
// para que se parezcan a un programa a medio escribir. Sin `--command` usa el `clrs` que haya compilado Cargo.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { JAVASCRIPT_GLOBAL_SYMBOLS } from "../../src/semantic/StandardSymbols.js";
import { createRandom } from "../../test/support/RandomPrograms.js";
import { EditorClient } from "./EditorClient.mjs";
import { ReferenceEditor, uriOf } from "./EditorReference.mjs";
import { chooseQuestions, normalizeAnswer } from "./EditorQuestions.mjs";
import { nameProgram, RANDOM_FAMILIES } from "./RandomCases.mjs";
import { findDifference } from "./ResultComparison.mjs";

/** Cuántas líneas se muestran antes y después de una diferencia. */
const CONTEXT = 12;
const CHANGED = new RegExp(`Tema\\(|\\b(?:__proto__|${JAVASCRIPT_GLOBAL_SYMBOLS.join("|")})\\b`, "u");
const SDK = fileURLToPath(new URL("../../sdk/", import.meta.url));
const { values: options } = parseArgs({
    options: {
        count: { type: "string", default: "100" }, seed: { type: "string", default: "1" }, group: { type: "string" },
        random: { type: "string" }, broken: { type: "boolean", default: false }, command: { type: "string" }, shown: { type: "string", default: "5" }
    }
});
const command = options.command ?? ["release", "debug"].flatMap(profile => ["clrs.exe", "clrs"].map(name => path.join(SDK, "target", profile, name)))
    .find(existsSync);

if (command == null) {
    console.error("Falta compilar el SDK: cargo build --package clrs");
    process.exit(2);
}

const next = createRandom(Number(options.seed));
const random = {
    integer: (from, to) => from + Math.floor(next() * (to - from + 1)),
    pick: items => items[Math.floor(next() * items.length)]
};
const programs = options.random != null ? createPrograms() : readdirSync(path.join(SDK, "pruebas/casos"))
    .filter(file => file.endsWith(".jsonl") && (options.group == null || file === `${options.group}.jsonl`))
    .flatMap(file => readFileSync(path.join(SDK, "pruebas/casos", file), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)))
    // Los nombres de JavaScript ya no existen, y los temas son otros: ver `docs/sdk/programas-de-referencia.md`.
    .filter(({ fragment, files }) => fragment !== true && !Object.values(files).some(text => CHANGED.test(text)));
const client = new EditorClient(command);
const counts = new Map();
let shown = 0;
let failures = 0;

await client.start();
for (let index = 0; index < Number(options.count); index += 1) {
    const { id, files: original } = options.random == null ? random.pick(programs) : programs[index];
    const files = varyWriting(options.broken ? breakProgram(original) : original);
    const [main] = Object.keys(files);
    const reference = new ReferenceEditor(files);
    const textDocument = { uri: uriOf(main) };

    client.open(files);
    for (const { method, params } of chooseQuestions(files[main], random)) {
        const [expected, actual] = (await Promise.all([reference, client].map(editor => editor.ask(method, { textDocument, ...params }))))
            .map(answer => normalizeAnswer(method, answer, textDocument.uri));

        if (reference.hasFailed) {
            failures += 1;
            break;
        }

        const difference = findDifference(JSON.stringify(expected), JSON.stringify(actual));
        const count = counts.get(method) ?? { equal: 0, different: 0 };

        counts.set(method, count);
        count[difference == null ? "equal" : "different"] += 1;
        if (difference != null && (shown += 1) <= Number(options.shown)) { show(id, files, method, params, difference); }
    }
}

const status = await client.stop();

for (const [method, { equal, different }] of counts) {
    console.log(`  ${method.padEnd(36)} ${equal} iguales, ${different} distintas`);
}
if (failures > 0) { console.log(`  En ${failures} programas, la 3.0.0 falló por dentro.`); }
process.exitCode = shown === 0 && status === 0 ? 0 : 1;

function show(id, files, method, params, { path: place, reference, actual }) {
    console.log(`\n${id}, ${method} ${JSON.stringify(params)}, en ${place}:\n  3.0.0: ${reference}\n  SDK:   ${actual}`);
    // Lo que rodea al lugar de la pregunta o, si es de todo el documento, su comienzo.
    const at = params.position?.line ?? 0;

    for (const [name, text] of Object.entries(files)) {
        const lines = text.split(/\r?\n/u).map((line, number) => `  ${String(number).padStart(3)} | ${line}`);

        console.log(`  --- ${name}\n${lines.slice(Math.max(0, at - CONTEXT), at + CONTEXT).join("\n")}`);
    }
}

function createPrograms() {
    const families = options.random === "todas" ? Object.keys(RANDOM_FAMILIES) : [options.random];

    return Array.from({ length: Number(options.count) }, (_, index) => {
        const family = families[index % families.length];
        const seed = Number(options.seed) * 100_000 + index;

        const source = RANDOM_FAMILIES[family](seed);

        return { id: `${family} ${seed}`, files: { [`/p/${nameProgram(source)}`]: source } };
    });
}

/** A veces, otros saltos de línea, tabulaciones o letras que ocupan más de un byte. */
function varyWriting(files) {
    const note = Object.values(files).some(text => text.includes("@etiqueta")) ? "// é " : "// 😀 é ";
    const changes = [
        [/\r?\n/gu, "\r\n"], [/^( {4})+/gmu, spaces => "\t".repeat(spaces.length / 4)], [/"([^"\n\\]*)"/gu, "\"$1ñ😀\""], [/\/\/ ?/gu, note]
    ].filter(() => random.integer(0, 9) === 0);

    return Object.fromEntries(Object.entries(files).map(([name, text]) =>
        // Con un emoji en un comentario, la 3.0.0 se equivocaba de sitio al buscar la prueba de unas etiquetas.
        // Las rutas de `incluir` también van entre comillas.
        [name, changes.reduce((result, [found, written]) => result.replace(found, (all, ...rest) =>
            all.startsWith("\"") && /clrs/u.test(all) ? all : typeof written === "function" ? written(all) : written.replace("$1", rest[0])), text)]));
}

/** Quita unos caracteres del archivo principal, o todo lo que sigue a un lugar. */
function breakProgram(files) {
    const [[main, text], ...others] = Object.entries(files);
    const start = random.integer(0, text.length);
    const end = random.integer(0, 3) === 0 ? text.length : Math.min(text.length, start + random.integer(1, 12));

    return Object.fromEntries([[main, (text.slice(0, start) + text.slice(end)).toWellFormed()], ...others]);
}
