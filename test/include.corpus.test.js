import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { SDK } from "./support/InstalledSdk.js";
import { analyzeFiles } from "./support/ProgramReader.js";
import { runProgram } from "./support/SdkPrograms.js";

/**
 * Corpus de `incluir`: programas de varios archivos en disco, con la salida o los errores que deben dar al ejecutarlos y al leerlos
 * para un diagrama.
 */

const PROJECT_ROOT = fileURLToPath(new URL("..", import.meta.url));
const FIXTURES = path.join(PROJECT_ROOT, "test", "fixtures", "include");
const CORPUS = JSON.parse(readFileSync(path.join(PROJECT_ROOT, "test", "fixtures", "include-corpus.v1.json"), "utf8"));
const ENTRIES = [...CORPUS.programs, ...CORPUS.rejections];
// Sólo corta un proceso colgado.
const PATIENCE_MS = 60_000;

const programOf = ({ id, main = "main.clrs" }) => path.join(FIXTURES, id, ...main.split("/"));
const slashed = file => file.replaceAll("\\", "/");

/** El programa y los demás archivos de su carpeta, para preguntar al SDK. */
function read(entry) {
    const main = programOf(entry);
    const others = readdirSync(path.join(FIXTURES, entry.id), { recursive: true, withFileTypes: true })
        .filter(item => item.isFile()).map(item => path.join(item.parentPath, item.name)).filter(file => file !== main);

    return analyzeFiles(Object.fromEntries([main, ...others].map(file => [slashed(file), readFileSync(file, "utf8")])));
}

/** Lo que hace `clrs` con un archivo. */
function run(file) {
    const { status, stdout, stderr, error } = spawnSync(SDK.command, [file], {
        encoding: "utf8", timeout: PATIENCE_MS, windowsHide: true, env: { ...process.env, NO_COLOR: "1" }
    });

    assert.equal(error, undefined);

    return { status, report: `${stdout}${stderr}`.replaceAll("\r\n", "\n") };
}

test("cada carpeta del corpus tiene su caso y cada caso, su carpeta", () => {
    const ids = ENTRIES.map(({ id }) => id);

    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual([...ids].sort(), readdirSync(FIXTURES).sort());
    for (const entry of ENTRIES) {
        assert.match(entry.name, /\S/u);
        assert.ok(existsSync(programOf(entry)), entry.id);
    }
});

for (const entry of CORPUS.programs) {
    test(`corpus: ${entry.name}`, () => {
        const { ok, diagnostics, linked, semanticModel } = read(entry);
        const root = `${slashed(path.join(FIXTURES, entry.id))}/`;

        assert.ok(ok, JSON.stringify(diagnostics));
        assert.deepEqual([...new Set(linked.ast.statements.map(({ location }) => slashed(location.sourceId).slice(root.length)))], entry.files,
            "cada archivo se carga una vez y después de sus dependencias");
        assert.ok(new CostAnalysisVisitor().costAnalysis(linked.ast, { semanticModel }).statementsCost.length > 0);

        const { status, report } = run(programOf(entry));

        assert.equal(status, entry.error == null ? 0 : 1, report);
        assert.ok(report.includes(`\n${entry.output.join("\n")}\n`), report);
        for (const text of Object.values(entry.error ?? {})) { assert.ok(report.includes(text), report); }
    });
}

for (const entry of CORPUS.rejections) {
    test(`corpus, rechazado: ${entry.name}`, () => {
        const { ok, diagnostics } = read(entry);
        const { status, report } = run(programOf(entry));

        assert.equal(ok, false);
        assert.deepEqual(diagnostics.map(({ code, message, location }) => ({ code, line: location.startLine, message })),
            entry.diagnostics.map(({ code, line, message }) => ({ code, line, message })));
        assert.equal(status, 1);
        for (const { message, related = [] } of entry.diagnostics) {
            assert.ok(report.includes(message), report);
            for (const { file, line } of related) { assert.ok(report.includes(`↳ Archivo ${file}, línea ${line}`), report); }
        }
    });
}

test("las carpetas y los archivos pueden tener espacios y tildes, y «/» es la raíz de la unidad", () => {
    const directory = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "clrs-incluir-")));
    const write = (name, text) => {
        const file = path.join(directory, ...name.split("/"));

        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, text, "utf8");

        return file;
    };

    try {
        const library = write("Mi proyecto/módulos comunes/cálculo básico.clrs", "Doblar(x)\n    retornar x * 2\n");
        const fromRoot = slashed(library).replace(/^[A-Z]:/u, "");

        assert.ok(fromRoot.startsWith("/"));
        for (const written of ["./módulos comunes/cálculo básico.clrs", fromRoot]) {
            const { status, report } = run(write("Mi proyecto/programa año.clrs", `incluir "${written}"\n\nescribir Doblar(4)\n`));

            assert.equal(status, 0, report);
            assert.match(report, /^8$/mu);
        }
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test("los ejemplos de «Inclusión de archivos» del README funcionan", async () => {
    const readme = readFileSync(path.join(PROJECT_ROOT, "README.md"), "utf8").replaceAll("\r\n", "\n");
    const section = /\n## \*\*Inclusión de archivos\*\*\n([\s\S]*?)\n## \*\*/u.exec(readme)?.[1];

    assert.ok(section, "el README describe la inclusión de archivos");

    // Cada ejemplo comienza con un comentario que nombra su archivo.
    const files = Object.fromEntries(
        [...section.matchAll(/```clrs-es\n(\/\/ (\S+\.clrs)\n[\s\S]*?)\n```/gu)].map(match => [`/p/${match[2]}`, match[1]])
    );
    const { "/p/programa.clrs": program, ...others } = files;

    assert.ok(Object.keys(others).length >= 1);
    assert.equal([...section.matchAll(/```clrs-es\n/gu)].length, Object.keys(files).length);
    assert.deepEqual((await runProgram(program, { files: others })).output, /```text\n([\s\S]*?)\n```/u.exec(section)[1].split("\n"));
});
