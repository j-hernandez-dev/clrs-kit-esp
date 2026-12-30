// Los casos guardados en sdk/pruebas/casos: un archivo por grupo y un programa por línea.
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fingerprint } from "./Fingerprint.mjs";
import { analyzeReference, debugReference, hasTests, runReference, testReference } from "./ReferenceResults.mjs";

export const CASES_DIRECTORY = fileURLToPath(new URL("../../sdk/pruebas/casos/", import.meta.url));

/** Los resultados que se comparan, con su nombre en los mensajes. */
export const ASPECTS = Object.freeze({ tree: "árbol", errors: "errores", run: "ejecución", steps: "pasos", stops: "paradas", tests: "pruebas" });

/** Ocupan mucho más que su programa: en un caso guardado sólo está su huella. */
const LONG_ASPECTS = new Set(["tree", "steps", "stops"]);

/**
 * Lo que hace la 3.0.0 con cada programa: el JSON de cada resultado. `run` falta en el que no se
 * ejecuta, porque tiene errores, abre ventanas o supera los límites. `stops` sólo está si se dice cómo
 * depurarlo, y `tests`, si su archivo es de pruebas.
 *
 * @param {readonly import("./ReferenceResults.mjs").ReferenceProgram[]} programs
 * @returns {Promise<{ tree: string, errors: string, run?: string, steps?: string, stops?: string, tests?: string }[]>}
 */
export async function computeReferences(programs) {
    const directory = await mkdtemp(path.join(os.tmpdir(), "clrs-referencia-"));
    const results = new Array(programs.length);
    let next = 0;
    const work = async () => {
        while (next < programs.length) {
            const index = next++;
            const { input, debug } = programs[index];
            const { tree, errors, code, program } = analyzeReference(programs[index]);
            const options = { directory, name: String(index), input, program };
            const executed = code == null ? null : await runReference(code, options);
            const found = {
                run: executed?.run, steps: executed?.steps,
                stops: executed == null || debug == null ? null : await debugReference(code, { ...options, debug }),
                tests: code == null || !hasTests(program) ? null : await testReference(program, options)
            };

            results[index] = {
                tree: tree ?? "null", errors,
                ...Object.fromEntries(Object.entries(found).filter(([, value]) => value != null).map(([aspect, value]) => [aspect, JSON.stringify(value)]))
            };
        }
    };

    try {
        await Promise.all(Array.from({ length: Math.max(1, os.availableParallelism() - 1) }, work));
    } finally {
        await rm(directory, { recursive: true, force: true });
    }

    return results;
}

/**
 * La línea de un caso. De los resultados largos sólo se guarda la huella.
 *
 * @param {string} group
 * @param {import("./ReferenceResults.mjs").ReferenceProgram} program
 * @param {{ tree: string, errors: string, run?: string, steps?: string, stops?: string, tests?: string }} reference
 */
export function writeCase(group, { files, fragment = false, input = "", debug = null }, reference) {
    const identity = JSON.stringify({ files, ...(fragment ? { fragment } : {}), ...(input === "" ? {} : { input }) });
    const id = `${group}/${fingerprint(identity).slice(0, 8)}`;
    const program = debug == null ? identity.slice(1, -1) : `${identity.slice(1, -1)},"debug":${JSON.stringify(debug)}`;
    const results = Object.keys(ASPECTS)
        .filter(aspect => reference[aspect] != null)
        .map(aspect => {
            const json = reference[aspect];

            return `"${aspect}":${LONG_ASPECTS.has(aspect) && json !== "null" ? JSON.stringify(fingerprint(json)) : json}`;
        });

    return `{"id":${JSON.stringify(id)},${program},${results.join(",")}}`;
}

/** @returns {Promise<{ group: string, line: string, program: import("./ReferenceResults.mjs").ReferenceProgram }[]>} */
export async function readCases(directory = CASES_DIRECTORY) {
    const files = (await readdir(directory)).filter(name => name.endsWith(".jsonl")).sort();
    const groups = await Promise.all(files.map(async name => {
        const text = await readFile(path.join(directory, name), "utf8");

        return text.split("\n").filter(line => line !== "").map(line => ({
            group: path.basename(name, ".jsonl"), line, program: JSON.parse(line)
        }));
    }));

    return groups.flat();
}

/** @param {{ group: string, line: string }[]} cases */
export async function saveCases(cases, directory = CASES_DIRECTORY) {
    for (const [group, items] of Map.groupBy(cases, item => item.group)) {
        const lines = [...new Set(items.map(item => item.line))].sort();

        await writeFile(path.join(directory, `${group}.jsonl`), `${lines.join("\n")}\n`);
    }
}
