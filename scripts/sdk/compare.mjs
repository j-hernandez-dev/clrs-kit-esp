// Compara lo que hacen la 3.0.0 y el SDK con un programa: su árbol, sus errores, su ejecución y sus pruebas.
//
// Uso:
//   node scripts/sdk/compare.mjs programa.clrs [otro.clrs ...] [--input entrada.txt]
//   node scripts/sdk/compare.mjs --random familia|todas [--count 100] [--seed 1]
//
// Las familias de programas al azar están en RandomCases.mjs. Termina con 1 si hay diferencias. Lo
// que el SDK todavía no hace se cuenta como pendiente. `CARGO` indica otro `cargo` que el del PATH.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { NodeSourceResolver } from "../../src/infrastructure/sources/NodeSourceResolver.js";
import { linkProgram } from "../../src/language/linking/ProgramLinker.js";
import { ASPECTS, computeReferences } from "./ReferenceCases.mjs";
import { nameProgram, RANDOM_FAMILIES } from "./RandomCases.mjs";
import { findDifference } from "./ResultComparison.mjs";

const SDK_DIRECTORY = fileURLToPath(new URL("../../sdk/", import.meta.url));

/** Con muchas diferencias, las primeras bastan para encontrar la causa. */
const SHOWN_DIFFERENCES = 5;

const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        input: { type: "string" }, random: { type: "string" },
        count: { type: "string", default: "100" }, seed: { type: "string", default: "1" }
    }
});
const programs = options.random == null ? readPrograms(positionals, options.input) : createPrograms(options);

if (programs.length === 0) {
    console.error("Indica un archivo CLRS, o --random con una familia.");
    process.exit(2);
}

const references = await computeReferences(programs.map(({ program }) => program));
// El que no se ejecutó en la 3.0.0 puede no terminar nunca. Con otro resultado ya anotado, el SDK tampoco lo ejecuta.
const answers = await askSdk(programs.map(({ program }, index) =>
    references[index].run === undefined ? { ...program, errors: null } : program));
const counts = Object.fromEntries(Object.keys(ASPECTS).map(aspect => [aspect, { equal: 0, pending: 0, different: 0 }]));
let shown = 0;

programs.forEach(({ name, program }, index) => {
    for (const [aspect, title] of Object.entries(ASPECTS)) {
        const reference = references[index][aspect];
        const answer = answers[index][aspect];

        if (reference == null) { continue; }
        if (answer === undefined) { counts[aspect].pending += 1; continue; }

        const difference = findDifference(reference, answer);

        counts[aspect][difference == null ? "equal" : "different"] += 1;
        if (difference != null && (shown += 1) <= SHOWN_DIFFERENCES) { show(name, program, title, difference); }
    }
});

if (shown > SHOWN_DIFFERENCES) { console.log(`\nY ${shown - SHOWN_DIFFERENCES} diferencias más.`); }
console.log(`\n${programs.length} programas`);
for (const [aspect, { equal, pending, different }] of Object.entries(counts)) {
    console.log(`  ${ASPECTS[aspect].padEnd(10)} ${equal} iguales, ${different} distintos, ${pending} pendientes en el SDK`);
}
process.exitCode = shown === 0 ? 0 : 1;

function show(name, program, title, { path: place, line, reference, actual }) {
    const where = [place, line == null ? "" : `línea ${line} del programa`].filter(text => text !== "").join(", ");

    console.log(`\n${name}, ${title}${where === "" ? "" : `, en ${where}`}:`);
    console.log(`  3.0.0: ${reference}\n  SDK:   ${actual}`);
    if (options.random != null) { console.log(Object.values(program.files)[0].split(/\r?\n/u).map(text => `  | ${text}`).join("\n")); }
}

function createPrograms({ random, count, seed }) {
    const families = random === "todas" ? Object.keys(RANDOM_FAMILIES) : [random];

    if (families.some(family => !Object.hasOwn(RANDOM_FAMILIES, family))) {
        console.error(`Familia desconocida: ${random}. Usa ${Object.keys(RANDOM_FAMILIES).join(", ")} o todas.`);
        process.exit(2);
    }

    return families.flatMap(family => Array.from({ length: Number(count) }, (_, index) => {
        const current = Number(seed) + index;
        const source = RANDOM_FAMILIES[family](current);

        return { name: `${family}, semilla ${current}`, program: { files: { [`/p/${nameProgram(source)}`]: source } } };
    }));
}

/** Cada programa, con los archivos que incluye. Las rutas pasan a ser las de una carpeta en memoria. */
function readPrograms(files, inputFile) {
    const input = inputFile == null ? "" : readFileSync(inputFile, "utf8");

    return files.map(file => {
        const disk = new NodeSourceResolver();
        const read = new Map();
        const main = disk.canonicalize(path.resolve(file));

        if (main == null) {
            console.error(`No se encontró «${file}».`);
            process.exit(2);
        }

        linkProgram({
            sourceId: main, resolver: {
                canonicalize: name => disk.canonicalize(name),
                read: id => { read.set(id, disk.read(id)); return read.get(id); }
            }
        });

        return { name: file, program: { files: moveToMemory(read, main), ...(input === "" ? {} : { input }) } };
    });
}

function moveToMemory(files, main) {
    const folders = [...files.keys()].map(file => file.split("/").slice(0, -1));
    let shared = 0;

    while (folders.every(folder => shared < folder.length && folder[shared] === folders[0][shared])) { shared += 1; }

    const ordered = [main, ...[...files.keys()].filter(file => file !== main)];

    return Object.fromEntries(ordered.map(file => [`/p/${file.split("/").slice(shared).join("/")}`, files.get(file)]));
}

/** El JSON de cada resultado del SDK; lo que no trae la respuesta está pendiente. */
async function askSdk(requests) {
    const child = spawn(process.env.CARGO ?? "cargo", ["run", "--quiet", "--package", "pruebas", "--", "evaluar"], {
        cwd: SDK_DIRECTORY, stdio: ["pipe", "pipe", "inherit"], windowsHide: true
    });
    let output = "";

    child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
    child.stdin.on("error", () => {});
    child.stdin.end(requests.map(request => `${JSON.stringify(request)}\n`).join(""));

    const status = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));

    if (status !== 0) { throw new Error(`El SDK no pudo evaluar los programas (código ${status}).`); }
    return output.split("\n").slice(0, -1).map(line => JSON.parse(line));
}
