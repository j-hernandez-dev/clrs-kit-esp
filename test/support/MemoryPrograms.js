import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";

import { CompilationService } from "../../src/compiler/services/CompilationService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";

/** Programas con `clrs.lib.mem`: se compilan como en la extensión y se ejecutan en su propio proceso. */

export const MAIN = "/p/main.clrs";
export const MEM = "incluir \"clrs.lib.mem\"\n";
export const main = (...lines) => `Principal()\n${lines.map(line => `    ${line}`).join("\n")}\n`;

const folder = mkdtempSync(path.join(os.tmpdir(), "clrs-mem-"));
let programs = 0;

after(() => rmSync(folder, { recursive: true, force: true }));

export function compile(source, files = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
    const { ast, semanticModel, sources } = service.prepareSource(source, MAIN);

    return service.createArtifact(ast, MAIN, { semanticModel, sources }).generatedCode;
}

/** Lo que le ocurre a un programa en el ejecutable: el módulo pasa a ser el cuerpo de una función, que sólo es estricta si ella lo dice. */
function asExecutable(code) {
    const body = code.replace(/^import \{ ([^}]+) \} from (['"][^'"]+['"]);?$/gmu, (_, names, module) =>
        `const { ${names.replaceAll(" as ", ": ")} } = require(${module});`);

    return `import { createRequire } from "node:module";
const AsyncFunction = Object.getPrototypeOf(async function() {}).constructor;
await new AsyncFunction("require", ${JSON.stringify(body)})(createRequire(import.meta.url));`;
}

/** @returns {Promise<{ status: number, output: string[], errors: string[] }>} */
export function run(source, { files = {}, input = "", isExecutable = false } = {}) {
    const program = path.join(folder, `${programs += 1}.mjs`);
    const lines = text => text.replaceAll("\r\n", "\n").split("\n").filter(line => line.trim() !== "");
    const code = compile(source, files);

    writeFileSync(program, isExecutable ? asExecutable(code) : code);

    return new Promise(resolve => {
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        const child = execFile(process.execPath, [program],
            { encoding: "utf8", timeout: 60000, windowsHide: true, maxBuffer: 1 << 24 },
            (error, stdout, stderr) => resolve({ status: error?.code ?? 0, output: lines(stdout), errors: lines(stderr) }));

        // Un programa que no lee puede terminar antes de recibir la entrada.
        child.stdin.on("error", () => {});
        child.stdin.end(input);
    });
}

export const diagnose = source => new LanguageDiagnosticsService().analyze(source, { sourcePath: MAIN }).diagnostics;
