// Los casos guardados en sdk/pruebas/casos: un archivo por grupo y un programa por línea.
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeReference, runReference, testReference } from "./ReferenceResults.mjs";

export const CASES_DIRECTORY = fileURLToPath(new URL("../../sdk/pruebas/casos/", import.meta.url));

/** Los resultados que se comparan, con su nombre en los mensajes. */
export const ASPECTS = Object.freeze({ tree: "árbol", errors: "errores", run: "ejecución", tests: "pruebas" });

/**
 * Lo que hace la 3.0.0 con cada programa: el JSON de cada resultado. `run` falta en el que no se
 * ejecuta, porque tiene errores, abre ventanas o supera los límites. `tests` sólo está si su archivo
 * es de pruebas.
 *
 * @param {readonly import("./ReferenceResults.mjs").ReferenceProgram[]} programs
 * @returns {Promise<{ tree: string, errors: string, run?: string, tests?: string }[]>}
 */
export async function computeReferences(programs) {
    const directory = await mkdtemp(path.join(os.tmpdir(), "clrs-referencia-"));
    const results = new Array(programs.length);
    let next = 0;
    const work = async () => {
        while (next < programs.length) {
            const index = next++;
            const { tree, errors, code, tested } = analyzeReference(programs[index]);
            const options = { directory, name: String(index) };
            const run = code == null ? null : await runReference(code, { ...options, input: programs[index].input });
            const tests = tested == null ? null : await testReference(tested, options);

            results[index] = {
                tree: tree ?? "null", errors, ...(run == null ? {} : { run: JSON.stringify(run) }),
                ...(tests == null ? {} : { tests: JSON.stringify(tests) })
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
 * La línea de un caso. Del árbol sólo se guarda la huella, porque ocupa mucho más que el programa.
 *
 * @param {string} group
 * @param {import("./ReferenceResults.mjs").ReferenceProgram} program
 * @param {{ tree: string, errors: string, run?: string, tests?: string }} reference
 */
export function writeCase(group, { files, fragment = false, input = "" }, { tree, errors, run, tests }) {
    const program = JSON.stringify({ files, ...(fragment ? { fragment } : {}), ...(input === "" ? {} : { input }) });
    const id = `${group}/${fingerprint(program).slice(0, 8)}`;
    const hash = tree === "null" ? tree : JSON.stringify(fingerprint(tree));

    return `{"id":${JSON.stringify(id)},${program.slice(1, -1)},"tree":${hash},"errors":${errors}${run == null ? "" : `,"run":${run}`}${tests == null ? "" : `,"tests":${tests}`}}`;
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

/** Huella de un texto en UTF-8: FNV-1a de 64 bits, igual que en `sdk/pruebas/src/lib.rs`. */
export function fingerprint(text) {
    let high = 0xcbf29ce4;
    let low = 0x84222325;

    for (const byte of Buffer.from(text, "utf8")) {
        low = (low ^ byte) >>> 0;

        // Se multiplica por 2^40 + 0x1b3 en dos mitades: 64 bits no caben en un número.
        const product = low * 0x1b3;

        high = (high * 0x1b3 + Math.floor(product / 0x100000000) + ((low << 8) >>> 0)) % 0x100000000;
        low = product % 0x100000000;
    }

    return high.toString(16).padStart(8, "0") + low.toString(16).padStart(8, "0");
}
