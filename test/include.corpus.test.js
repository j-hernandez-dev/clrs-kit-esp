import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
    existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { NodeSourceResolver } from "../src/infrastructure/sources/NodeSourceResolver.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { normalizeSourcePath, relativeSourcePath, sourceDirectory } from "../src/language/linking/SourcePaths.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";

/**
 * Corpus de `incluir`: programas de varios archivos en disco, con la salida o
 * los diagnósticos que deben dar. Cada uno pasa por la compilación, el editor
 * y, si es válido, la ejecución, que deben coincidir entre sí.
 */

const PROJECT_ROOT = fileURLToPath(new URL("..", import.meta.url));
const FIXTURES = path.join(PROJECT_ROOT, "test", "fixtures", "include");
const CLI = path.join(PROJECT_ROOT, "src", "compiler", "CliEntry.js");
const CORPUS = JSON.parse(readFileSync(path.join(PROJECT_ROOT, "test", "fixtures", "include-corpus.v1.json"), "utf8"));
// Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
const PROCESS_TIMEOUT_MS = 60000;

function scenarioOf(entry) {
    const directory = path.join(FIXTURES, entry.id);
    const sourcePath = path.join(directory, ...(entry.main ?? "main.clrs").split("/"));

    return { sourcePath, sourceCode: readFileSync(sourcePath, "utf8") };
}

function clrsFilesOf(directory) {
    return readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter(item => item.isFile() && item.name.endsWith(".clrs"))
        .map(item => path.join(item.parentPath, item.name));
}

/** Genera el JavaScript del programa enlazado sin escribirlo. */
function compile(sourceCode, sourcePath, sourceResolver = new NodeSourceResolver()) {
    const compilation = new CompilationService({ sourceResolver });
    const { ast, semanticModel, sources } = compilation.prepareSource(sourceCode, sourcePath);

    return compilation.createArtifact(ast, sourcePath, { semanticModel, sources });
}

function analyzeInEditor(sourceCode, sourcePath, sourceResolver = new NodeSourceResolver()) {
    return new LanguageDiagnosticsService({ sourceResolver }).analyze(sourceCode, { sourcePath });
}

function runNode(args, input = undefined) {
    const execution = spawnSync(process.execPath, args, {
        input,
        encoding: "utf8",
        timeout: PROCESS_TIMEOUT_MS,
        windowsHide: true,
        env: { ...process.env, FORCE_COLOR: undefined, NO_COLOR: "1" }
    });

    assert.equal(execution.error, undefined, String(execution.error));

    return execution;
}

function execute(generatedCode) {
    return runNode(["--input-type=module"], generatedCode);
}

/** Un diagnóstico con el nombre de cada archivo relativo al analizado. */
function describe(diagnostic, sourcePath) {
    const directory = sourceDirectory(normalizeSourcePath(realpathSync.native(sourcePath)));
    const related = (diagnostic.related ?? []).map(item => ({
        file: relativeSourcePath(directory, item.location.sourceId),
        line: item.location.startLine
    }));

    return {
        code: diagnostic.code,
        line: diagnostic.location.startLine,
        message: diagnostic.message,
        ...(related.length === 0 ? {} : { related })
    };
}

test("cada carpeta del corpus tiene su caso y cada caso, su carpeta", () => {
    const ids = [...CORPUS.programs, ...CORPUS.rejections].map(entry => entry.id);

    assert.equal(CORPUS.schemaVersion, 1);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual([...ids].sort(), readdirSync(FIXTURES).sort());

    for (const entry of [...CORPUS.programs, ...CORPUS.rejections]) {
        assert.match(entry.name, /\S/u);
        assert.equal(existsSync(scenarioOf(entry).sourcePath), true, entry.id);
    }
});

for (const entry of CORPUS.programs) {
    test(`corpus: ${entry.name}`, () => {
        const { sourcePath, sourceCode } = scenarioOf(entry);
        const root = normalizeSourcePath(realpathSync.native(path.join(FIXTURES, entry.id)));
        const editor = analyzeInEditor(sourceCode, sourcePath);

        assert.equal(editor.ok, true, JSON.stringify(editor.diagnostics));
        assert.deepEqual(
            editor.linked.units.map(unit => relativeSourcePath(root, unit.id)),
            entry.files,
            "cada archivo se carga una vez y después de sus dependencias"
        );

        const artifact = compile(sourceCode, sourcePath);
        const escapedRoot = JSON.stringify(PROJECT_ROOT).slice(1, -1);

        assert.equal(artifact.generatedCode.includes(escapedRoot), false);
        assert.equal(artifact.generatedCode.includes(normalizeSourcePath(PROJECT_ROOT)), false);

        const execution = execute(artifact.generatedCode);

        assert.deepEqual(execution.stdout.trimEnd().split(/\r?\n/u), entry.output);
        assert.equal(execution.status === 0, entry.error == null, execution.stderr);

        if (entry.error != null) {
            assert.ok(execution.stderr.includes(entry.error.message), execution.stderr);
            assert.ok(execution.stderr.includes(entry.error.place), execution.stderr);
        }
    });
}

for (const entry of CORPUS.rejections) {
    test(`corpus, rechazado: ${entry.name}`, () => {
        const { sourcePath, sourceCode } = scenarioOf(entry);
        const editor = analyzeInEditor(sourceCode, sourcePath);

        assert.equal(editor.ok, false);
        assert.deepEqual(editor.diagnostics.map(item => describe(item, sourcePath)), entry.diagnostics);

        assert.throws(() => compile(sourceCode, sourcePath), error => {
            assert.deepEqual(
                error.diagnostics.map(item => describe(
                    { ...item, code: item.code ?? error.code, location: item.location ?? error.location },
                    sourcePath
                )),
                entry.diagnostics,
                "la ejecución informa lo mismo que el editor"
            );

            return true;
        });
    });
}

test("los programas del corpus están formateados y tienen análisis de costo", () => {
    const formatter = new CLRSFormatter();

    for (const entry of CORPUS.programs) {
        for (const file of clrsFilesOf(path.join(FIXTURES, entry.id))) {
            const source = readFileSync(file, "utf8");

            assert.equal(
                formatter.format(source, { ast: parseSource(source).ast, tabSize: 4, insertSpaces: true }),
                source,
                file
            );
        }

        const { sourcePath, sourceCode } = scenarioOf(entry);
        const snapshot = new DocumentAnalysisService({
            languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver: new NodeSourceResolver() }),
            analyzeCost: ast => new CompilationService().analyzeCostAST(ast)
        }).analyzeDocument({ uri: entry.id, version: 1, getText: () => sourceCode, sourcePath });

        assert.equal(snapshot.diagnostics.length, 0, entry.id);
        assert.ok(snapshot.getDocumentCostAnalysisResult() != null, entry.id);
    }
});

test("el CLI ejecuta un programa de varios archivos y rechaza uno con ciclo", () => {
    const [valid] = CORPUS.programs;
    const accepted = runNode([CLI, scenarioOf(valid).sourcePath]);

    assert.equal(accepted.status, 0, accepted.stderr);
    assert.ok(accepted.stdout.replaceAll("\r\n", "\n").includes(valid.output.join("\n")), accepted.stdout);

    const [cycle] = CORPUS.rejections;
    const rejected = runNode([CLI, scenarioOf(cycle).sourcePath]);
    const report = `${rejected.stdout}${rejected.stderr}`;

    assert.equal(rejected.status, 1);
    assert.ok(report.includes("Error de inclusión"), report);
    assert.ok(report.includes(cycle.diagnostics[0].message), report);
    assert.ok(report.includes("↳ Archivo b.clrs, línea 1"), report);
    assert.equal(report.includes("No ejecutado"), true);
});

test("las carpetas y los archivos pueden tener espacios y tildes", () => {
    withDirectory({
        "Mi proyecto/programa año.clrs": "incluir \"./módulos comunes/cálculo básico.clrs\"\n\nescribir Doblar(4)\n",
        "Mi proyecto/módulos comunes/cálculo básico.clrs": "Doblar(x)\n    retornar x * 2\n"
    }, directory => {
        const sourcePath = path.join(directory, "Mi proyecto", "programa año.clrs");
        const artifact = compile(readFileSync(sourcePath, "utf8"), sourcePath);

        assert.equal(execute(artifact.generatedCode).stdout.trim(), "8");
    });
});

test("«/» parte de la raíz de la unidad del archivo", () => {
    withDirectory({ "lib/util.clrs": "Doblar(x)\n    retornar x * 2\n" }, directory => {
        const fromRoot = normalizeSourcePath(path.join(directory, "lib", "util.clrs")).replace(/^[A-Z]:/u, "");
        const sourceCode = `incluir "${fromRoot}"\n\nescribir Doblar(5)\n`;
        const sourcePath = path.join(directory, "main.clrs");

        assert.ok(fromRoot.startsWith("/"));

        const artifact = compile(sourceCode, sourcePath);

        assert.equal(execute(artifact.generatedCode).stdout.trim(), "10");
    });
});

test("los ejemplos de «Inclusión de archivos» del README funcionan", () => {
    const readme = readFileSync(path.join(PROJECT_ROOT, "README.md"), "utf8").replaceAll("\r\n", "\n");
    const section = /\n## \*\*Inclusión de archivos\*\*\n([\s\S]*?)\n## \*\*/u.exec(readme)?.[1];

    assert.ok(section, "el README describe la inclusión de archivos");

    // Cada ejemplo comienza con un comentario que nombra su archivo.
    const files = Object.fromEntries(
        [...section.matchAll(/```clrs-es\n(\/\/ (\S+\.clrs)\n[\s\S]*?)\n```/gu)].map(match => [`/p/${match[2]}`, match[1]])
    );
    const output = /```text\n([\s\S]*?)\n```/u.exec(section)[1];
    const mainPath = "/p/programa.clrs";
    const sourceResolver = new MemorySourceResolver(files);

    assert.ok(Object.keys(files).length >= 2);
    assert.equal([...section.matchAll(/```clrs-es\n/gu)].length, Object.keys(files).length);

    for (const [sourcePath, sourceCode] of Object.entries(files)) {
        const { ok, diagnostics } = analyzeInEditor(sourceCode, sourcePath, sourceResolver);
        assert.equal(ok, true, `${sourcePath}: ${JSON.stringify(diagnostics)}`);
    }

    const artifact = compile(files[mainPath], mainPath, sourceResolver);

    assert.equal(execute(artifact.generatedCode).stdout.trimEnd().replaceAll("\r\n", "\n"), output);
});

function withDirectory(files, action) {
    const directory = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "clrs-incluir-")));

    try {
        for (const [name, text] of Object.entries(files)) {
            const target = path.join(directory, ...name.split("/"));
            mkdirSync(path.dirname(target), { recursive: true });
            writeFileSync(target, text, "utf8");
        }

        action(directory);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}
