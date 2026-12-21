import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

import { linkProgram } from "../src/language/linking/ProgramLinker.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import {
    normalizeSourcePath,
    relativeSourcePath,
    resolveIncludeTarget,
    sourceBaseName,
    sourceDirectory,
    sourceRoot
} from "../src/language/linking/SourcePaths.js";
import { NodeSourceResolver } from "../src/infrastructure/sources/NodeSourceResolver.js";
import { IncludeError } from "../src/errors/IncludeError.js";
import { FrontendInputError, LexicalError } from "../src/errors/FrontendErrors.js";
import { formatLanguageError, formatTerminalError } from "../src/errors/ErrorFormatter.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";

/**
 * Bloque 3 de `incluir`: rutas, resolutores y enlazador. Cada archivo se
 * carga una vez, con sus dependencias antes; los problemas de un archivo
 * incluido aparecen en la línea `incluir` del archivo analizado.
 */

function link(files, sourceId, options = {}) {
    return linkProgram({
        sourceId,
        resolver: new MemorySourceResolver(files, options),
        ...options.request
    });
}

function names(program) {
    return program.units.map(unit => program.sourceName(unit.id));
}

function run(program) {
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        input: new JavaScriptGenerator().generate(program.ast).generatedCode,
        encoding: "utf8",
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        timeout: 60000,
        windowsHide: true
    });

    assert.equal(execution.status, 0, execution.stderr);

    return execution.stdout.trim().split(/\r?\n/u).filter(Boolean);
}

function collectLocations(value, found = [], seen = new Set()) {
    if (value == null || typeof value !== "object" || seen.has(value)) {
        return found;
    }

    seen.add(value);

    for (const [key, child] of Object.entries(value)) {
        if (key === "location" && child != null) {
            found.push(child);
        } else {
            collectLocations(child, found, seen);
        }
    }

    return found;
}

const DIAMOND = {
    "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"\nescribir \"main\"",
    "/p/b.clrs": "incluir \"./lib/d.clrs\"\nescribir \"b\"",
    "/p/c.clrs": "incluir \"./lib/d.clrs\"\nescribir \"c\"",
    "/p/lib/d.clrs": "escribir \"d\""
};

// Rutas ----------------------------------------------------------------------

test("normalizeSourcePath unifica separadores, unidad y segmentos", () => {
    assert.equal(normalizeSourcePath("c:\\Usuarios\\ana\\.\\p\\..\\main.clrs"), "C:/Usuarios/ana/main.clrs");
    assert.equal(normalizeSourcePath("C:/a//b/"), "C:/a/b");
    assert.equal(normalizeSourcePath("/home/ana/../../../x.clrs"), "/x.clrs");
    assert.equal(normalizeSourcePath("C:/../x.clrs"), "C:/x.clrs");
    assert.equal(normalizeSourcePath("main.clrs"), null);
    assert.equal(normalizeSourcePath("./main.clrs"), null);
    assert.equal(normalizeSourcePath("//servidor/x.clrs"), null);
    assert.equal(normalizeSourcePath(""), null);
});

test("resolveIncludeTarget parte de la carpeta del archivo o de la raíz de su unidad", () => {
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "./util.clrs"), "/p/src/util.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "./lib/./util.clrs"), "/p/src/lib/util.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "../comun/mat.clrs"), "/p/comun/mat.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "../../../../x.clrs"), "/x.clrs");
    assert.equal(resolveIncludeTarget("/p/src/main.clrs", "/lib/x.clrs"), "/lib/x.clrs");
    assert.equal(resolveIncludeTarget("D:/p/main.clrs", "/lib/x.clrs"), "D:/lib/x.clrs");
    assert.equal(resolveIncludeTarget("D:/p/main.clrs", "../x.clrs"), "D:/x.clrs");
});

test("relativeSourcePath, sourceDirectory, sourceRoot y sourceBaseName", () => {
    assert.equal(sourceRoot("C:/p/a.clrs"), "C:/");
    assert.equal(sourceRoot("/p/a.clrs"), "/");
    assert.equal(sourceDirectory("C:/p/a.clrs"), "C:/p/");
    assert.equal(sourceDirectory("/a.clrs"), "/");
    assert.equal(sourceBaseName("/p/lib/a.clrs"), "a.clrs");
    assert.equal(relativeSourcePath("/p/", "/p/main.clrs"), "main.clrs");
    assert.equal(relativeSourcePath("/p/", "/p/lib/d.clrs"), "lib/d.clrs");
    assert.equal(relativeSourcePath("/p/src/", "/p/comun/m.clrs"), "../comun/m.clrs");
    assert.equal(relativeSourcePath("C:/p/", "D:/x.clrs"), "D:/x.clrs");
});

// Resolutores ------------------------------------------------------------------

test("el resolutor en memoria distingue mayúsculas salvo que se le indique", () => {
    const sensitive = new MemorySourceResolver({ "/p/Util.clrs": "x = 1" });
    const insensitive = new MemorySourceResolver({ "C:\\P\\Util.clrs": "x = 1" }, { caseInsensitive: true });

    assert.equal(sensitive.canonicalize("/p/Util.clrs"), "/p/Util.clrs");
    assert.equal(sensitive.canonicalize("/p/util.clrs"), null);
    assert.equal(insensitive.canonicalize("C:/p/UTIL.clrs"), "C:/P/Util.clrs");
    assert.equal(insensitive.read("C:/P/Util.clrs"), "x = 1");
    assert.throws(() => sensitive.read("/p/otro.clrs"));
    assert.throws(() => new MemorySourceResolver({ "util.clrs": "" }), TypeError);
});

test("el resolutor de disco usa la ruta real y solo acepta archivos", () => {
    const directory = mkdtempSync(join(tmpdir(), "clrs-link-"));

    try {
        mkdirSync(join(directory, "lib"));
        writeFileSync(join(directory, "lib", "util.clrs"), "Doble(x)\n    retornar x * 2\n");

        const resolver = new NodeSourceResolver();
        const base = normalizeSourcePath(directory);
        const real = resolver.canonicalize(`${base}/lib/util.clrs`);

        assert.match(real, /\/lib\/util\.clrs$/u);
        assert.equal(real, normalizeSourcePath(real));
        assert.equal(resolver.read(real), "Doble(x)\n    retornar x * 2\n");
        assert.equal(resolver.canonicalize(`${base}/lib`), null);
        assert.equal(resolver.canonicalize(`${base}/lib/falta.clrs`), null);
        assert.equal(resolver.canonicalize(`${base}/lib/util.clrs/otra.clrs`), null);

        if (process.platform === "win32") {
            assert.equal(resolver.canonicalize(`${base}/LIB/Util.clrs`), real);
        }
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test("el resolutor de disco no oculta errores inesperados del sistema", () => {
    const resolver = new NodeSourceResolver({
        realpath() {
            throw Object.assign(new Error("sin permiso"), { code: "EACCES" });
        }
    });

    assert.throws(() => resolver.canonicalize("/p/a.clrs"), /sin permiso/u);
});

// Enlace ---------------------------------------------------------------------------

test("en un diamante cada archivo se carga una vez y las dependencias van primero", () => {
    const reads = [];
    const resolver = new MemorySourceResolver(DIAMOND);
    const program = linkProgram({
        sourceId: "/p/main.clrs",
        resolver: {
            canonicalize: path => resolver.canonicalize(path),
            read(sourceId) {
                reads.push(sourceId);
                return resolver.read(sourceId);
            }
        }
    });

    assert.equal(program.ok, true);
    assert.deepEqual(program.errors, []);
    assert.deepEqual(names(program), ["lib/d.clrs", "b.clrs", "c.clrs", "main.clrs"]);
    assert.deepEqual(reads.sort(), ["/p/b.clrs", "/p/c.clrs", "/p/lib/d.clrs", "/p/main.clrs"]);
    assert.equal(program.root, program.unit("/p/main.clrs"));
});

test("el programa enlazado ejecuta los archivos en orden", () => {
    assert.deepEqual(run(link(DIAMOND, "/p/main.clrs")), ["d", "b", "c", "main"]);
});

test("el Principal de un archivo incluido termina antes del cuerpo del que lo incluye", () => {
    const program = link({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nescribir \"cuerpo\"",
        "/p/lib.clrs": "escribir \"lib global\"\nPrincipal()\n    escribir \"lib principal\""
    }, "/p/main.clrs");

    assert.deepEqual(run(program), ["lib global", "lib principal", "cuerpo"]);
});

test("cada archivo ve lo suyo y lo que incluye, de forma transitiva, nunca al que lo incluye", () => {
    const program = link(DIAMOND, "/p/main.clrs");

    assert.deepEqual([...program.visibleFrom("/p/lib/d.clrs")], ["/p/lib/d.clrs"]);
    assert.deepEqual([...program.visibleFrom("/p/b.clrs")].sort(), ["/p/b.clrs", "/p/lib/d.clrs"]);
    assert.deepEqual([...program.visibleFrom("/p/c.clrs")].sort(), ["/p/c.clrs", "/p/lib/d.clrs"]);
    assert.deepEqual(
        [...program.visibleFrom("/p/main.clrs")].sort(),
        ["/p/b.clrs", "/p/c.clrs", "/p/lib/d.clrs", "/p/main.clrs"]
    );
    assert.equal(program.visibleFrom("/p/b.clrs").has("/p/c.clrs"), false);
    assert.deepEqual([...program.visibleFrom("/p/otro.clrs")], []);
});

test("cada unidad registra sus inclusiones, su destino y sus dependencias directas", () => {
    const program = link(DIAMOND, "/p/main.clrs");
    const main = program.root;

    assert.deepEqual(
        main.includes.map(item => [item.path, item.targetId, item.status]),
        [["./b.clrs", "/p/b.clrs", "linked"], ["./c.clrs", "/p/c.clrs", "linked"]]
    );
    assert.deepEqual(main.dependencies, ["/p/b.clrs", "/p/c.clrs"]);
    assert.deepEqual(program.unit("/p/c.clrs").dependencies, ["/p/lib/d.clrs"]);
});

test("una inclusión directa de lo que ya trae otro archivo no es un error", () => {
    const program = link({
        "/p/a.clrs": "incluir \"./d.clrs\"\nincluir \"./b.clrs\"",
        "/p/b.clrs": "incluir \"./d.clrs\"",
        "/p/d.clrs": "x = 1"
    }, "/p/a.clrs");

    assert.equal(program.ok, true);
    assert.deepEqual(names(program), ["d.clrs", "b.clrs", "a.clrs"]);
});

test("el AST enlazado reúne las instrucciones y cada ubicación conserva su archivo", () => {
    const program = link(DIAMOND, "/p/main.clrs");

    assert.equal(program.ast.statements.length, 4);
    assert.deepEqual(
        program.ast.statements.map(statement => statement.location.sourceId),
        ["/p/lib/d.clrs", "/p/b.clrs", "/p/c.clrs", "/p/main.clrs"]
    );
    assert.equal(program.ast.includes, program.root.ast.includes);
    assert.ok(
        collectLocations(program.ast.statements)
            .every(location => typeof location.sourceId === "string")
    );
    assert.doesNotThrow(() => new SemanticAnalyzer().analyze(program.ast));
});

test("el texto del archivo analizado puede venir de quien llama, como un buffer sin guardar", () => {
    const program = link(DIAMOND, "/p/main.clrs", {
        request: { sourceCode: "incluir \"./lib/d.clrs\"\nescribir \"editado\"" }
    });

    assert.deepEqual(names(program), ["lib/d.clrs", "main.clrs"]);
    assert.deepEqual(run(program), ["d", "editado"]);
});

test("en un disco sin mayúsculas, dos escrituras del mismo archivo son un duplicado", () => {
    const program = link({
        "C:/P/main.clrs": "incluir \"./Lib/Util.clrs\"\nincluir \"./lib/util.clrs\"",
        "C:/P/Lib/Util.clrs": "x = 1"
    }, "c:\\p\\main.clrs", { caseInsensitive: true });

    assert.equal(program.rootId, "C:/P/main.clrs");
    assert.equal(program.units.length, 2);
    assert.equal(program.errors.length, 1);
    assert.equal(program.errors[0].code, "CLRS_INCLUDE_DUPLICATE");
    assert.equal(
        program.errors[0].message,
        "El archivo «./lib/util.clrs» ya se incluyó como «./Lib/Util.clrs» en la línea 1 de la cabecera."
    );
});

test("«/» incluye desde la raíz de la unidad del archivo", () => {
    const program = link({
        "D:/proyectos/app/main.clrs": "incluir \"/comun/mat.clrs\"\nescribir Doble(2)",
        "D:/comun/mat.clrs": "Doble(x)\n    retornar x * 2"
    }, "D:/proyectos/app/main.clrs");

    assert.equal(program.ok, true);
    assert.deepEqual(names(program), ["../../comun/mat.clrs", "main.clrs"]);
    assert.deepEqual(run(program), ["4"]);
});

// Errores ----------------------------------------------------------------------------

test("el mismo archivo dos veces en una cabecera es un error en la segunda inclusión", () => {
    const program = link({
        "/p/main.clrs": "incluir \"./a.clrs\"\nincluir \"./b.clrs\"\nincluir \"./x/../a.clrs\"",
        "/p/a.clrs": "x = 1",
        "/p/b.clrs": "z = 2"
    }, "/p/main.clrs");
    const [error] = program.errors;

    assert.equal(program.errors.length, 1);

    assert.equal(program.ok, false);
    assert.ok(error instanceof IncludeError);
    assert.equal(error.code, "CLRS_INCLUDE_DUPLICATE");
    assert.equal(error.phase, "link");
    assert.equal(error.message, "El archivo «./x/../a.clrs» ya se incluyó como «./a.clrs» en la línea 1 de la cabecera.");
    assert.deepEqual(error.location, { startLine: 3, startColumn: 9, endLine: 3, endColumn: 23, sourceId: "/p/main.clrs" });
    assert.equal(error.sourceId, "/p/main.clrs");
    assert.deepEqual(names(program), ["a.clrs", "b.clrs", "main.clrs"]);
    assert.deepEqual(program.root.includes.map(item => item.status), ["linked", "linked", "duplicate"]);
});

test("un archivo que no existe es un error en su línea incluir", () => {
    const program = link({ "/p/main.clrs": "incluir \"./falta.clrs\"\nescribir 1" }, "/p/main.clrs");
    const [error] = program.errors;

    assert.equal(error.code, "CLRS_INCLUDE_NOT_FOUND");
    assert.equal(error.message, "No se encontró el archivo «./falta.clrs».");
    assert.equal(error.location.startLine, 1);
    assert.deepEqual(error.diagnostics[0].data, {
        kind: "include",
        reason: "not-found",
        path: "./falta.clrs",
        resolvedPath: "/p/falta.clrs"
    });
    assert.equal(program.root.includes[0].status, "not-found");
    assert.ok(program.ast != null, "el resto del programa sigue enlazado");
});

test("dos inclusiones del mismo archivo inexistente también son un duplicado", () => {
    const program = link({ "/p/main.clrs": "incluir \"./falta.clrs\"\nincluir \"./falta.clrs\"" }, "/p/main.clrs");

    assert.deepEqual(program.errors.map(error => error.code), ["CLRS_INCLUDE_NOT_FOUND", "CLRS_INCLUDE_DUPLICATE"]);
});

test("un archivo que se incluye a sí mismo es un ciclo", () => {
    const program = link({ "/p/main.clrs": "incluir \"./main.clrs\"\nescribir 1" }, "/p/main.clrs");
    const [error] = program.errors;

    assert.equal(error.code, "CLRS_INCLUDE_CYCLE");
    assert.equal(error.message, "El archivo «./main.clrs» se incluye a sí mismo.");
    assert.deepEqual(names(program), ["main.clrs"]);
});

test("un ciclo se informa en la línea incluir de cada archivo que lo forma", () => {
    const files = {
        "/p/a.clrs": "escribir 0\n",
        "/p/main.clrs": "incluir \"./b.clrs\"\nescribir 1",
        "/p/b.clrs": "incluir \"./main.clrs\"\nescribir 2"
    };
    const fromMain = link(files, "/p/main.clrs");
    const fromB = link(files, "/p/b.clrs");

    assert.equal(fromMain.errors.length, 1);
    assert.equal(fromMain.errors[0].code, "CLRS_INCLUDE_FAILED");
    assert.equal(
        fromMain.errors[0].message,
        "En el archivo incluido «./b.clrs»: Inclusión circular: main.clrs → b.clrs → main.clrs."
    );
    assert.deepEqual(fromMain.errors[0].diagnostics[0].related, [{
        message: "Inclusión circular: main.clrs → b.clrs → main.clrs.",
        location: { startLine: 1, startColumn: 9, endLine: 1, endColumn: 21, sourceId: "/p/b.clrs" }
    }]);
    assert.equal(fromMain.errors[0].location.sourceId, "/p/main.clrs");

    assert.equal(fromB.errors[0].message, "En el archivo incluido «./main.clrs»: Inclusión circular: b.clrs → main.clrs → b.clrs.");
    assert.equal(fromB.errors[0].location.sourceId, "/p/b.clrs");
});

test("un ciclo entre archivos incluidos se informa en la entrada del archivo analizado", () => {
    const program = link({
        "/p/main.clrs": "incluir \"./b.clrs\"",
        "/p/b.clrs": "incluir \"./c.clrs\"",
        "/p/c.clrs": "incluir \"./b.clrs\""
    }, "/p/main.clrs");
    const [error] = program.errors;

    assert.equal(error.message, "En el archivo incluido «./b.clrs»: Inclusión circular: b.clrs → c.clrs → b.clrs.");
    assert.deepEqual(error.diagnostics[0].data.codes, ["CLRS_INCLUDE_CYCLE"]);
    assert.equal(error.diagnostics[0].related[0].location.sourceId, "/p/c.clrs");
});

test("los errores de un archivo incluido llegan a la línea incluir con su ubicación real", () => {
    const program = link({
        "/p/main.clrs": "incluir \"./ok.clrs\"\nincluir \"./b.clrs\"\nescribir 1",
        "/p/ok.clrs": "x = 1",
        "/p/b.clrs": "incluir \"./lib/c.clrs\"\nincluir \"falta.clrs\"",
        "/p/lib/c.clrs": "escribir $"
    }, "/p/main.clrs");
    const [error] = program.errors;

    assert.equal(program.errors.length, 1);
    assert.equal(error.code, "CLRS_INCLUDE_FAILED");
    assert.equal(error.message, "El archivo incluido «./b.clrs» tiene 2 errores.");
    assert.equal(error.location.startLine, 2);
    assert.deepEqual(
        error.diagnostics[0].related.map(item => [item.location.sourceId, item.location.startLine, item.message]),
        [
            ["/p/lib/c.clrs", 1, "Carácter no reconocido: «$»."],
            ["/p/b.clrs", 2, "La ruta de «incluir» debe empezar con «./», «../» o «/», por ejemplo «./falta.clrs»."]
        ]
    );
    assert.deepEqual(error.diagnostics[0].data.codes, ["CLRS_LEXICAL_ERROR", "CLRS_INCLUDE_INVALID_PATH"]);
    assert.deepEqual(names(program), ["ok.clrs", "lib/c.clrs", "b.clrs", "main.clrs"]);
    assert.equal(program.unit("/p/lib/c.clrs").ast, null);
    assert.equal(program.unit("/p/b.clrs").includes[0].status, "failed");
});

test("la forma de las rutas del archivo analizado la informa su análisis semántico", () => {
    const program = link({ "/p/main.clrs": "incluir \"util.clrs\"\nescribir 1" }, "/p/main.clrs");

    assert.deepEqual(program.errors, []);
    assert.equal(program.root.includes[0].status, "invalid");
    assert.throws(
        () => new SemanticAnalyzer().analyze(program.ast),
        error => error.code === "CLRS_INCLUDE_INVALID_PATH"
    );
});

test("un archivo incluido que no se puede leer es un error de inclusión", () => {
    const resolver = new MemorySourceResolver({
        "/p/main.clrs": "incluir \"./bloqueado.clrs\"",
        "/p/bloqueado.clrs": "x = 1"
    });
    const program = linkProgram({
        sourceId: "/p/main.clrs",
        resolver: {
            canonicalize: path => resolver.canonicalize(path),
            read(sourceId) {
                if (sourceId.endsWith("bloqueado.clrs")) {
                    throw new Error("EACCES");
                }

                return resolver.read(sourceId);
            }
        }
    });

    assert.equal(program.errors[0].code, "CLRS_INCLUDE_UNREADABLE");
    assert.equal(program.errors[0].message, "No se pudo leer el archivo «./bloqueado.clrs».");
    assert.equal(program.errors[0].cause.message, "EACCES");
});

test("si el archivo analizado no se puede analizar, no se enlaza nada", () => {
    const program = link({ "/p/main.clrs": "incluir \"./a.clrs\"\nescribir $", "/p/a.clrs": "x = 1" }, "/p/main.clrs");

    assert.equal(program.ok, false);
    assert.equal(program.ast, null);
    assert.equal(program.errors.length, 1);
    assert.ok(program.errors[0] instanceof LexicalError);
    assert.equal(program.errors[0].sourceId, "/p/main.clrs");
    assert.deepEqual(names(program), ["main.clrs"]);
    assert.equal(program.toError(), program.errors[0]);
});

test("los errores quedan en orden de línea y toError los reúne", () => {
    const program = link({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./falta.clrs\"\nincluir \"./b.clrs\"",
        "/p/b.clrs": "incluir \"./nada.clrs\""
    }, "/p/main.clrs");

    assert.deepEqual(
        program.errors.map(error => [error.location.startLine, error.code]),
        [[1, "CLRS_INCLUDE_FAILED"], [2, "CLRS_INCLUDE_NOT_FOUND"], [3, "CLRS_INCLUDE_DUPLICATE"]]
    );

    const aggregate = program.toError();

    assert.equal(aggregate.code, "CLRS_INCLUDE_ERRORS");
    assert.equal(aggregate.message, "Se encontraron 3 errores al incluir archivos.");
    assert.equal(aggregate.diagnostics.length, 3);
    assert.equal(link(DIAMOND, "/p/main.clrs").toError(), null);
});

test("el formateador muestra la ubicación real con el nombre relativo del archivo", () => {
    const program = link({
        "/p/main.clrs": "incluir \"./lib/b.clrs\"",
        "/p/lib/b.clrs": "incluir \"./c.clrs\""
    }, "/p/main.clrs");
    const text = formatLanguageError(program.errors[0], null, program.displayOptions);

    assert.equal(text, [
        "[Error de inclusión] En el archivo incluido «./lib/b.clrs»: No se encontró el archivo «./c.clrs».",
        "Línea 1, columna 9",
        "  ↳ Archivo lib/b.clrs, línea 1, columna 9: No se encontró el archivo «./c.clrs»."
    ].join("\n"));

    const terminal = formatTerminalError(program.toError(), {
        ...program.displayOptions,
        terminalUI: {
            header: () => "",
            activity: value => value,
            error: value => value,
            secondary: value => value,
            separator: () => "",
            status: value => value
        }
    });

    assert.match(terminal, /Error de inclusión/u);
    assert.match(terminal, /↳ Archivo lib\/b\.clrs, línea 1, columna 9: No se encontró el archivo «\.\/c\.clrs»\./u);
});

test("los errores agregados muestran las relacionadas de cada diagnóstico", () => {
    const program = link({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./falta.clrs\"",
        "/p/b.clrs": "incluir \"./nada.clrs\""
    }, "/p/main.clrs");
    const text = formatLanguageError(program.toError(), null, program.displayOptions);

    assert.match(text, /- En el archivo incluido «\.\/b\.clrs»: No se encontró el archivo «\.\/nada\.clrs»\./u);
    assert.match(text, /    ↳ Archivo b\.clrs, línea 1, columna 9: No se encontró el archivo «\.\/nada\.clrs»\./u);
    assert.match(text, /- No se encontró el archivo «\.\/falta\.clrs»\./u);
});

test("el enlazador valida su entrada", () => {
    const resolver = new MemorySourceResolver(DIAMOND);

    assert.throws(() => linkProgram({ resolver }), FrontendInputError);
    assert.throws(() => linkProgram({ sourceId: "main.clrs", resolver }), /debe ser absoluta/u);
    assert.throws(() => linkProgram({ sourceId: "/p/main.clrs", resolver: {} }), TypeError);
    assert.throws(
        () => linkProgram({ sourceId: "/p/nada.clrs", resolver }),
        error => error instanceof FrontendInputError && /No se pudo leer/u.test(error.message)
    );
});
