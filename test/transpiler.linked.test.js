import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";

import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { RuntimeLocationInstrumentation } from "../src/compiler/runtime/RuntimeLocationInstrumentation.js";
import { buildProgramRuntime } from "../src/compiler/runtime/ProgramRuntimeSource.js";
import { createRuntimeSources } from "../src/compiler/LinkedProgramSources.js";
import { linkProgram } from "../src/language/linking/ProgramLinker.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { IncludeError } from "../src/errors/IncludeError.js";
import { FrontendInputError } from "../src/errors/FrontendErrors.js";
import { formatLanguageError, formatTerminalError } from "../src/errors/ErrorFormatter.js";
import { AnalyzeCostUseCase } from "../src/application/usecases/AnalyzeCostUseCase.js";
import { generate as pipelineGenerate } from "../src/compiler/Pipeline.js";

/**
 * Bloque 5 de `incluir`: un programa enlazado se compila en un solo
 * JavaScript; las ubicaciones de los archivos incluidos llevan su índice y
 * los errores de ejecución dicen en qué archivo ocurrieron.
 */

const FILES = {
    "/p/main.clrs": "incluir \"./lib/util.clrs\"\nPrincipal()\n    escribir Doble(21)\n    escribir Divide(1, 0)",
    "/p/lib/util.clrs": "Doble(x)\n    retornar x * 2\n\nDivide(a, b)\n    para i = 1 hasta 3 paso b\n        a = a + i\n    retornar a"
};

function service(files = FILES) {
    return new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
}

function generateLinked(files = FILES, sourcePath = "/p/main.clrs") {
    const compilation = service(files);
    const prepared = compilation.prepareSource(files[sourcePath], sourcePath);

    return {
        prepared,
        output: new JavaScriptGenerator().generate(prepared.ast, {
            semanticModel: prepared.semanticModel,
            sources: prepared.sources
        })
    };
}

function execute(code) {
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        input: code,
        encoding: "utf8",
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        timeout: 60000,
        windowsHide: true
    });

    return {
        status: execution.status,
        stdout: execution.stdout.trim().split(/\r?\n/u).filter(Boolean),
        stderr: execution.stderr.trim()
    };
}

function markers(code) {
    return code.match(/setRuntimeLocation_\w+\([^)]*\)/gu) ?? [];
}

const TERMINAL = {
    header: () => "",
    activity: value => value,
    error: value => value,
    secondary: value => value,
    separator: () => "",
    status: value => value
};

// Un solo archivo no cambia ---------------------------------------------------------

test("un archivo sin cabecera se prepara y genera exactamente como antes", () => {
    const source = "Doble(x)\n    retornar x * 2\nescribir Doble(3)";
    const prepared = service().prepareSource(source, "/p/solo.clrs");
    const direct = new JavaScriptGenerator().generate(parseSource(source).ast);
    const viaService = new JavaScriptGenerator().generate(prepared.ast, { sources: prepared.sources });

    assert.equal(prepared.linked, null);
    assert.equal(prepared.sources, null);
    assert.equal(prepared.semanticModel, null);
    assert.equal(prepared.ast.statements[0].location.sourceId, undefined);
    assert.equal(viaService.generatedCode, direct.generatedCode);
    assert.doesNotMatch(direct.generatedCode, /sourceIndex|runtimeSourceName/u);
    assert.ok(markers(direct.userCode).every(marker => marker.split(",").length <= 5));
});

test("un archivo sin cabecera no necesita ruta", () => {
    assert.doesNotThrow(() => service().prepareSource("escribir 1", null));
});

test("el runtime de un programa de un archivo no cambia con una tabla de un solo archivo", () => {
    const plain = buildProgramRuntime(undefined);
    const single = buildProgramRuntime(undefined, { sources: { names: ["main.clrs"] } });

    assert.equal(single.library, plain.library);
    assert.equal(single.endProgram, plain.endProgram);
});

// Marcadores ------------------------------------------------------------------------

test("solo las ubicaciones de los archivos incluidos llevan su índice", () => {
    const instrumentation = new RuntimeLocationInstrumentation({ programKey: "k" });
    const at = sourceId => ({ startLine: 2, startColumn: 3, endLine: 2, endColumn: 9, ...(sourceId ? { sourceId } : {}) });

    instrumentation.setSources({ rootId: "/p/main.clrs", ids: ["/p/a.clrs", "/p/b.clrs", "/p/main.clrs"] });

    assert.equal(instrumentation.call(at("/p/main.clrs")), "setRuntimeLocation_k(2, 3, 2, 9)");
    assert.equal(instrumentation.call(at(null)), "setRuntimeLocation_k(2, 3, 2, 9)");
    assert.equal(instrumentation.call(at("/p/b.clrs")), "setRuntimeLocation_k(2, 3, 2, 9, true, 1)");
    assert.equal(instrumentation.call(at("/p/b.clrs"), { debug: false }), "setRuntimeLocation_k(2, 3, 2, 9, false, 1)");
    assert.equal(instrumentation.call(at("/p/otro.clrs")), "setRuntimeLocation_k(2, 3, 2, 9)");

    const restore = instrumentation.setSources(null);

    assert.equal(instrumentation.call(at("/p/b.clrs")), "setRuntimeLocation_k(2, 3, 2, 9)");
    restore();
    assert.equal(instrumentation.call(at("/p/a.clrs")), "setRuntimeLocation_k(2, 3, 2, 9, true, 0)");
});

test("el programa enlazado se genera en un solo JavaScript con la tabla de archivos", () => {
    const { prepared, output } = generateLinked();

    assert.deepEqual(prepared.sources.ids, ["/p/lib/util.clrs", "/p/main.clrs"]);
    assert.deepEqual(prepared.sources.names, ["lib/util.clrs", "main.clrs"]);
    assert.match(output.generatedCode, /function runtimeSourceName_clrs\(index\)/u);
    assert.match(output.generatedCode, /\["lib\/util\.clrs","main\.clrs"\]/u);
    const all = markers(output.userCode);

    assert.equal(all[0], "setRuntimeLocation_clrs(2, 5, 2, 18, true, 0)");
    assert.ok(all.filter(marker => marker.endsWith(", true, 0)")).length >= 3);
    assert.ok(all.includes("setRuntimeLocation_clrs(3, 5, 3, 22)"));
    assert.ok(all.includes("setRuntimeLocation_clrs(4, 5, 4, 25)"));
});

test("el generador restaura su estado: una generación sin tabla no hereda la anterior", () => {
    const generator = new JavaScriptGenerator();
    const { prepared } = generateLinked();

    generator.generate(prepared.ast, { semanticModel: prepared.semanticModel, sources: prepared.sources });

    const after = generator.generate(parseSource("escribir 1").ast);

    assert.doesNotMatch(after.generatedCode, /sourceIndex|runtimeSourceName/u);
});

// Ejecución ---------------------------------------------------------------------------

test("los errores de ejecución de un archivo incluido dicen en qué archivo ocurrieron", () => {
    const result = execute(generateLinked().output.generatedCode);

    assert.equal(result.status, 70);
    assert.deepEqual(result.stdout, ["42"]);
    assert.match(result.stderr, /El paso del ciclo «para» debe ser un número mayor que cero/u);
    assert.match(result.stderr, /\n {2}Archivo lib\/util\.clrs, línea 5, columna 29$/u);
});

test("los errores del archivo principal conservan su forma", () => {
    const files = {
        "/p/main.clrs": "incluir \"./lib.clrs\"\nescribir Doble(2)\ncero = Doble(0)\npara i = 1 hasta 3 paso cero\n    escribir i",
        "/p/lib.clrs": "Doble(x)\n    retornar x * 2"
    };
    const result = execute(generateLinked(files).output.generatedCode);

    assert.equal(result.status, 70);
    // El paso se comprueba al terminar cada vuelta: la primera llega a escribir.
    assert.deepEqual(result.stdout, ["4", "1"]);
    assert.match(result.stderr, /\n {2}Línea 4, columna 25$/u);
    assert.doesNotMatch(result.stderr, /Archivo/u);
});

test("el programa enlazado ejecuta cada archivo en orden y reasigna sus variables", () => {
    const files = {
        "/p/main.clrs": "incluir \"./contador.clrs\"\nincluir \"./saludo.clrs\"\ncuenta = cuenta + 1\nescribir \"main\", cuenta",
        "/p/contador.clrs": "cuenta = 10\nescribir \"contador\"",
        "/p/saludo.clrs": "Principal()\n    escribir \"saludo principal\""
    };
    const result = execute(generateLinked(files).output.generatedCode);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout, ["contador", "saludo principal", "main 11"]);
});

// Disco ---------------------------------------------------------------------------------

test("compileSource enlaza desde el disco y escribe un solo JavaScript sin rutas absolutas", async () => {
    const directory = mkdtempSync(join(tmpdir(), "clrs-b5-"));

    try {
        mkdirSync(join(directory, "lib"));
        writeFileSync(join(directory, "main.clrs"), FILES["/p/main.clrs"]);
        writeFileSync(join(directory, "lib", "util.clrs"), FILES["/p/lib/util.clrs"]);

        const sourcePath = join(directory, "main.clrs");
        const artifact = await new CompilationService().compileSource(
            readFileSync(sourcePath, "utf8"),
            sourcePath
        );
        const code = readFileSync(artifact.outputPath, "utf8");
        const result = execute(code);

        assert.equal(artifact.outputPath, join(directory, ".clrs", "js", "main.js"));
        assert.equal(code.includes(directory), false);
        assert.equal(code.includes(directory.replaceAll("\\", "/")), false);
        assert.deepEqual(result.stdout, ["42"]);
        assert.match(result.stderr, /Archivo lib\/util\.clrs, línea 5, columna 29/u);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test("una ruta relativa del archivo se resuelve desde la carpeta de trabajo", () => {
    const directory = mkdtempSync(join(tmpdir(), "clrs-b5-"));

    try {
        const source = "incluir \"./lib.clrs\"\nescribir Doble(1)";
        const sourcePath = join(directory, "main.clrs");

        writeFileSync(join(directory, "lib.clrs"), "Doble(x)\n    retornar x * 2");
        writeFileSync(sourcePath, source);

        const prepared = new CompilationService().prepareSource(source, relative(process.cwd(), sourcePath));

        assert.deepEqual(prepared.sources.names, ["lib.clrs", "main.clrs"]);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test("la API histórica Pipeline.generate también enlaza los archivos incluidos", async () => {
    const directory = mkdtempSync(join(tmpdir(), "clrs-b5-"));

    try {
        writeFileSync(join(directory, "lib.clrs"), "Doble(x)\n    retornar x * 2");

        const sourcePath = join(directory, "main.clrs");
        const source = "incluir \"./lib.clrs\"\nescribir Doble(5)";

        writeFileSync(sourcePath, source);
        await pipelineGenerate(source, sourcePath);

        const result = execute(readFileSync(join(directory, ".clrs", "js", "main.js"), "utf8"));

        assert.deepEqual(result.stdout, ["10"]);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

// Errores de compilación ----------------------------------------------------------------

test("un error de enlace detiene la compilación y se presenta con nombres relativos", async () => {
    const files = {
        "/p/main.clrs": "incluir \"./lib/b.clrs\"\nescribir 1",
        "/p/lib/b.clrs": "incluir \"./c.clrs\""
    };
    const compilation = service(files);

    await assert.rejects(
        compilation.compileSource(files["/p/main.clrs"], "/p/main.clrs"),
        error => {
            assert.ok(error instanceof IncludeError);
            assert.equal(error.sourceDisplay.rootSourceId, "/p/main.clrs");
            assert.match(
                formatLanguageError(error),
                /↳ Archivo lib\/b\.clrs, línea 1, columna 9: No se encontró el archivo «\.\/c\.clrs»\./u
            );
            assert.match(
                formatTerminalError(error, { terminalUI: TERMINAL }),
                /Error de inclusión/u
            );
            return true;
        }
    );

    const attempt = await compilation.tryCompileSource(files["/p/main.clrs"], "/p/main.clrs");

    assert.equal(attempt.ok, false);
    assert.equal(attempt.errors[0].code, "CLRS_INCLUDE_FAILED");
});

test("un error semántico del programa enlazado también detiene la compilación", () => {
    assert.throws(
        () => service({
            "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
            "/p/b.clrs": "F()\n    retornar 1",
            "/p/c.clrs": "F()\n    retornar 2"
        }).prepareSource("incluir \"./b.clrs\"\nincluir \"./c.clrs\"", "/p/main.clrs"),
        error => error.code === "CLRS_INCLUDE_COLLISION"
    );
});

test("incluir en un archivo sin ruta pide guardarlo primero", () => {
    for (const sourcePath of [null, "", "   "]) {
        assert.throws(
            () => service().prepareSource("incluir \"./lib/util.clrs\"\nescribir 1", sourcePath),
            error =>
                error instanceof FrontendInputError &&
                /guarda primero el archivo/u.test(error.message)
        );
    }
});

// Costo --------------------------------------------------------------------------------

test("el análisis de costo de un archivo con cabecera usa el programa enlazado", () => {
    const report = service().analyzeSource(FILES["/p/main.clrs"], "/p/main.clrs");
    const result = new AnalyzeCostUseCase({ compilationService: service() })
        .execute({ sourceCode: FILES["/p/main.clrs"], sourcePath: "/p/main.clrs" });

    assert.ok(report != null);
    assert.equal(result.ok, true);
});

test("createRuntimeSources nunca deja una ruta absoluta en el código", () => {
    // La ruta real de lib.clrs está en otra unidad, como con un enlace simbólico.
    const files = new MemorySourceResolver({
        "C:/p/main.clrs": "incluir \"./lib.clrs\"\nescribir 1",
        "D:/otra/lib.clrs": "x = 1"
    });
    const resolver = {
        canonicalize: path => path === "C:/p/lib.clrs" ? "D:/otra/lib.clrs" : files.canonicalize(path),
        read: sourceId => files.read(sourceId)
    };
    const sources = createRuntimeSources(linkProgram({ sourceId: "C:/p/main.clrs", resolver }));

    assert.deepEqual(sources.ids, ["D:/otra/lib.clrs", "C:/p/main.clrs"]);
    assert.deepEqual(sources.names, ["lib.clrs", "main.clrs"]);
});
