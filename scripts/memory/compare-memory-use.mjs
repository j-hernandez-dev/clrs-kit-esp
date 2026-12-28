// Cuánta memoria ocupa un programa normal y cuánta el mismo programa hecho con «clrs.lib.mem».
//
//     node scripts/memory/compare-memory-use.mjs [--times 3] [arreglo lista …]
//
// Cada programa de `programs/` se compila como en la extensión y se ejecuta en su propio proceso. Se apunta lo que
// ocupó ese proceso, como lo enseña el administrador de tareas: lo máximo y lo que ocupaba al terminar, cuando los
// que usan la biblioteca ya lo han liberado todo. También lo que tardó. Es una medición: depende del equipo y no
// decide si algo está bien.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

import { CompilationService } from "../../src/compiler/services/CompilationService.js";

const PROGRAMS = fileURLToPath(new URL("programs/", import.meta.url));
/** Las variantes de cada programa, en el orden en que se enseñan. */
const VARIANTS = new Map([["normal", "normal"], ["memoria", "`Reservar` y `Liberar`"], ["propiedad", "`ReservarConPropiedad`"]]);
const MARK = "@@medida ";

/** Se carga antes que el programa y, al terminar, dice lo que costó. */
const PROBE = `const start = performance.now();
process.on("exit", () => {
    const { rss } = process.memoryUsage();

    process.stderr.write("\\n${MARK}" + JSON.stringify({
        time: performance.now() - start, most: process.resourceUsage().maxRSS / 1024, last: rss / 1024 / 1024
    }) + "\\n");
});`;

const { values, positionals } = parseArgs({ options: { times: { type: "string", default: "3" } }, allowPositionals: true });
const folder = mkdtempSync(path.join(os.tmpdir(), "clrs-memoria-"));
const service = new CompilationService();

async function measure(name, source) {
    const program = path.join(folder, `${name}.mjs`);
    const { ast, semanticModel, sources } = service.prepareSource(source, `/${name}.clrs`);

    writeFileSync(program, service.createArtifact(ast, `/${name}.clrs`, { semanticModel, sources }).generatedCode);

    const runs = [];

    // De uno en uno: varios a la vez se quitan memoria y tiempo.
    for (let count = 0; count < Number(values.times); count += 1) {
        const { stdout, stderr } = await promisify(execFile)(process.execPath, ["--import", pathToProbe, program], { encoding: "utf8", maxBuffer: 1 << 26 });

        runs.push({ output: stdout.trim(), ...JSON.parse(stderr.slice(stderr.lastIndexOf(MARK) + MARK.length)) });
    }

    const least = field => Math.min(...runs.map(run => run[field]));

    return { output: runs[0].output, time: least("time"), most: least("most"), last: least("last") };
}

const pathToProbe = `data:text/javascript,${encodeURIComponent(PROBE)}`;

try {
    const files = readdirSync(PROGRAMS).filter(file => file.endsWith(".clrs"));
    const names = [...new Set(files.map(file => file.split(".")[0]))].filter(name => positionals.length === 0 || positionals.includes(name));
    const empty = await measure("vacio", "Principal()\n    escribir 0\n");

    console.log(`Un programa que no hace nada ocupa ${empty.most.toFixed(0)} MB: es lo que necesita Node.\n`);
    console.log("| Programa | Variante | Lo máximo | Al terminar | Tiempo |\n| --- | --- | ---: | ---: | ---: |");
    for (const name of names) {
        let expected = null;

        for (const [variant, title] of VARIANTS) {
            if (!files.includes(`${name}.${variant}.clrs`)) { continue; }

            const { output, time, most, last } = await measure(`${name}-${variant}`, readFileSync(path.join(PROGRAMS, `${name}.${variant}.clrs`), "utf8"));

            expected ??= output;
            assert.equal(output, expected, `«${name}» no da lo mismo con ${title}.`);
            console.log(`| ${name} | ${title} | ${most.toFixed(0)} MB | ${last.toFixed(0)} MB | ${time.toFixed(0)} ms |`);
        }
    }
} finally {
    rmSync(folder, { recursive: true, force: true });
}
