import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { CompilationService } from "../../src/compiler/services/CompilationService.js";

/** El JavaScript de un programa CLRS, como lo ejecuta y lo exporta el kit. */
export function compileProgram(source) {
    const service = new CompilationService();
    const { ast, semanticModel, sources } = service.prepareSource(source, "programa.clrs");

    return service.generator.generate(ast, { semanticModel, sources }).generatedCode;
}

/**
 * Ejecuta un programa en su propio proceso, dentro de una carpeta vacía.
 *
 * @param {string} source
 * @param {{ input?: string, env?: Record<string, string>, prepare?: (directory: string) => Promise<void> }} [options]
 * `input`: lo que recibe por la entrada, que después se cierra.
 * @returns {Promise<{ status: number, lines: string[], error: string }>}
 */
export async function runProgram(source, { input = "", env = {}, prepare = async () => {} } = {}) {
    const directory = await mkdtemp(path.join(os.tmpdir(), "clrs-programa-"));

    try {
        const file = path.join(directory, "programa.mjs");

        await writeFile(file, compileProgram(source));
        await prepare(directory);

        const child = spawn(process.execPath, [file], {
            cwd: directory, env: { ...process.env, ...env }, timeout: 60_000, windowsHide: true
        });
        const read = stream => {
            let text = "";

            stream.setEncoding("utf8").on("data", chunk => { text += chunk; });
            return () => text.replaceAll("\r\n", "\n");
        };
        const [output, error] = [read(child.stdout), read(child.stderr)];

        // Un programa que no lee puede terminar antes de recibir la entrada.
        child.stdin.on("error", () => {});
        child.stdin.end(input);

        const status = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));

        return { status, lines: output().split("\n").slice(0, -1), error: error().trim() };
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}
