import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { linkProgram } from "../src/language/linking/ProgramLinker.js";
import { analyzeLinkedSemantics } from "../src/language/linking/LinkedSemantics.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { SemanticError } from "../src/errors/SemanticError.js";
import { IncludeError } from "../src/errors/IncludeError.js";
import { formatLanguageError } from "../src/errors/ErrorFormatter.js";
import {
    SemanticCallDiagnosticCode,
    SemanticCallDiagnosticsService
} from "../src/language/diagnostics/SemanticCallDiagnosticsService.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";

/**
 * Bloque 4 de `incluir`: cada archivo usa sus nombres y los de lo que
 * incluye; los archivos que no se ven entre sí chocan en la inclusión que
 * los reúne, y los errores de un incluido llegan a la línea `incluir`.
 */

function analyze(files, sourceId = "/p/main.clrs") {
    const linked = linkProgram({
        sourceId,
        resolver: new MemorySourceResolver(files)
    });

    return { linked, result: analyzeLinkedSemantics(linked) };
}

function errorsOf(files, sourceId) {
    const { linked, result } = analyze(files, sourceId);

    return result.errors.map(error => formatLanguageError(error, null, linked.displayOptions));
}

function onlyError(files, sourceId) {
    const { result } = analyze(files, sourceId);

    assert.equal(result.errors.length, 1, result.errors.map(error => error.message).join("\n"));

    return result.errors[0];
}

function unusedFunctions(ast, semanticModel) {
    return new SemanticCallDiagnosticsService()
        .diagnose({ ok: true, ast, semanticModel })
        .filter(item => item.code === SemanticCallDiagnosticCode.UNUSED_FUNCTION)
        .map(item => item.data.functionName);
}

function unusedInSource(source) {
    const { ast } = parseSource(source);

    return unusedFunctions(ast, new SemanticAnalyzer().analyze(ast));
}

function run(files) {
    const { linked } = analyze(files);
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        input: new JavaScriptGenerator().generate(linked.ast).generatedCode,
        encoding: "utf8",
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        timeout: 60000,
        windowsHide: true
    });

    assert.equal(execution.status, 0, execution.stderr);

    return execution.stdout.trim().split(/\r?\n/u).filter(Boolean);
}

// Visibilidad -------------------------------------------------------------------

test("el archivo que incluye usa las funciones y variables del incluido", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nx = 5\nescribir Doble(x) + base",
        "/p/lib.clrs": "base = 1\nDoble(n)\n    retornar n * 2"
    });

    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
    assert.ok(result.semanticModel != null);
    assert.equal(result.toError(), null);
});

test("la visibilidad es transitiva", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./b.clrs\"\nescribir D() + total",
        "/p/b.clrs": "incluir \"./d.clrs\"",
        "/p/d.clrs": "total = 1\nD()\n    retornar 4"
    });

    assert.equal(result.ok, true);
});

test("un archivo incluido no ve las funciones ni las variables del que lo incluye", () => {
    const error = onlyError({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nRaiz()\n    retornar 1\nzeta = 2",
        "/p/lib.clrs": "escribir Raiz()\nescribir zeta"
    });

    assert.ok(error instanceof IncludeError);
    assert.equal(error.code, "CLRS_INCLUDE_FAILED");
    assert.equal(error.message, "El archivo incluido «./lib.clrs» tiene 2 errores.");
    assert.deepEqual(error.location, { startLine: 1, startColumn: 9, endLine: 1, endColumn: 20, sourceId: "/p/main.clrs" });
    assert.deepEqual(
        error.diagnostics[0].related.map(item => [item.location.sourceId, item.location.startLine, item.message]),
        [
            ["/p/lib.clrs", 1, "El identificador «Raiz» no está definido."],
            ["/p/lib.clrs", 2, "El identificador «zeta» no está definido."]
        ]
    );
    assert.deepEqual(error.diagnostics[0].data.codes, ["CLRS_UNDEFINED_IDENTIFIER", "CLRS_UNDEFINED_IDENTIFIER"]);
});

test("un archivo incluido no ve a sus hermanos", () => {
    const error = onlyError({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
        "/p/b.clrs": "B()\n    retornar 1",
        "/p/c.clrs": "escribir B()"
    });

    assert.equal(error.message, "En el archivo incluido «./c.clrs»: El identificador «B» no está definido.");
    assert.equal(error.location.startLine, 2);
});

test("una función del incluido no ve las variables globales del que lo incluye", () => {
    const error = onlyError({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nlimite = 3\nescribir Tope()",
        "/p/lib.clrs": "Tope()\n    retornar limite"
    });

    assert.match(error.message, /El identificador «limite» no está definido/u);
});

test("el archivo que incluye puede reasignar las variables del incluido", () => {
    const files = {
        "/p/main.clrs": "incluir \"./lib.clrs\"\ncontador = contador + 1\nescribir contador",
        "/p/lib.clrs": "contador = 0"
    };
    const { result } = analyze(files);

    assert.equal(result.ok, true);
    assert.deepEqual(run(files), ["1"]);
});

test("dos archivos que reasignan la variable de una dependencia común no chocan", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"\nescribir cuenta",
        "/p/b.clrs": "incluir \"./d.clrs\"\ncuenta = cuenta + 1",
        "/p/c.clrs": "incluir \"./d.clrs\"\ncuenta = cuenta + 10",
        "/p/d.clrs": "cuenta = 0"
    });

    assert.equal(result.ok, true);
});

test("un archivo que incluye a otro puede reasignar su variable sin chocar", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
        "/p/b.clrs": "x = 1",
        "/p/c.clrs": "incluir \"./b.clrs\"\nx = 2"
    });

    assert.equal(result.ok, true);
});

test("las referencias del modelo siguen el orden de ejecución de los archivos", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nescribir Doble(1)",
        "/p/lib.clrs": "\n\n\nDoble(n)\n    retornar n * 2"
    });

    assert.deepEqual(
        result.semanticModel.references.map(reference => [reference.node.name, reference.node.location.sourceId]),
        [["n", "/p/lib.clrs"], ["Doble", "/p/main.clrs"]]
    );
    assert.equal(result.semanticModel.linkage.rootId, "/p/main.clrs");
});

test("el uso de la GUI en un archivo incluido se detecta en el programa", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./ventana.clrs\"\nescribir 1",
        "/p/ventana.clrs": "incluir \"clrs.lib.gui\"\nVentana(\"v\", \"Título\")"
    });

    assert.equal(result.ok, true);
    assert.equal(result.semanticModel.gui.usage.requiresGui, true);
});

// Choques -------------------------------------------------------------------------

test("dos archivos hermanos con la misma función chocan en la segunda inclusión", () => {
    const error = onlyError({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
        "/p/b.clrs": "F()\n    retornar 1",
        "/p/c.clrs": "F()\n    retornar 2"
    });

    assert.ok(error instanceof SemanticError);
    assert.equal(error.code, "CLRS_INCLUDE_COLLISION");
    assert.equal(error.message, "La función «F» de c.clrs choca con la de b.clrs.");
    assert.deepEqual(error.location, { startLine: 2, startColumn: 9, endLine: 2, endColumn: 18, sourceId: "/p/main.clrs" });
    assert.deepEqual(error.diagnostics[0].data, {
        kind: "include-collision",
        name: "F",
        earlier: { sourceId: "/p/b.clrs", kind: "function" },
        later: { sourceId: "/p/c.clrs", kind: "function" }
    });
});

test("dos archivos hermanos con la misma variable global chocan una sola vez", () => {
    assert.deepEqual(errorsOf({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"\nescribir x",
        "/p/b.clrs": "x = 1",
        "/p/c.clrs": "x = 2\nx = 3"
    }), [
        "[Error semántico] La variable global «x» de c.clrs choca con la de b.clrs.\nLínea 2, columna 9"
    ]);
});

test("una función y una variable global con el mismo nombre chocan en ambos órdenes", () => {
    assert.equal(
        onlyError({
            "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
            "/p/b.clrs": "x = 1",
            "/p/c.clrs": "x()\n    retornar 2"
        }).message,
        "La función «x» de c.clrs choca con la variable global «x» de b.clrs."
    );
    assert.equal(
        onlyError({
            "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
            "/p/b.clrs": "x()\n    retornar 2",
            "/p/c.clrs": "x = 1"
        }).message,
        "La variable global «x» de c.clrs choca con la función «x» de b.clrs."
    );
});

test("con tres hermanos, cada choque se informa en su propia inclusión", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"\nincluir \"./d.clrs\"",
        "/p/b.clrs": "F()\n    retornar 1",
        "/p/c.clrs": "F()\n    retornar 2",
        "/p/d.clrs": "F()\n    retornar 3"
    });

    assert.deepEqual(
        result.errors.map(error => [error.location.startLine, error.message]),
        [
            [2, "La función «F» de c.clrs choca con la de b.clrs."],
            [3, "La función «F» de d.clrs choca con la de b.clrs."]
        ]
    );
});

test("un choque dentro de un archivo incluido llega a la línea incluir del analizado", () => {
    const error = onlyError({
        "/p/main.clrs": "incluir \"./w.clrs\"",
        "/p/w.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
        "/p/b.clrs": "F()\n    retornar 1",
        "/p/c.clrs": "F()\n    retornar 2"
    });

    assert.ok(error instanceof IncludeError);
    assert.equal(error.message, "En el archivo incluido «./w.clrs»: La función «F» de c.clrs choca con la de b.clrs.");
    assert.deepEqual(error.diagnostics[0].related[0].location, {
        startLine: 2, startColumn: 9, endLine: 2, endColumn: 18, sourceId: "/p/w.clrs"
    });
});

test("los nombres locales y de bloque de archivos hermanos no chocan", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./b.clrs\"\nincluir \"./c.clrs\"",
        "/p/b.clrs": "si VERDAD\n    temporal = 1\nUno(n)\n    suma = n\n    retornar suma",
        "/p/c.clrs": "si VERDAD\n    temporal = 2\nDos(n)\n    suma = n\n    retornar suma\npara i = 1 hasta 2\n    escribir i"
    });

    assert.equal(result.ok, true);
});

test("redeclarar en el archivo que incluye una función del incluido es un duplicado", () => {
    const error = onlyError({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nF()\n    retornar 2",
        "/p/lib.clrs": "\nF()\n    retornar 1"
    });

    assert.equal(error.code, "CLRS_DUPLICATE_FUNCTION");
    assert.equal(error.message, "La función «F» ya fue declarada en lib.clrs, línea 2.");
    assert.deepEqual(error.location, { startLine: 2, startColumn: 1, endLine: 2, endColumn: 1, sourceId: "/p/main.clrs" });
});

test("dos Principal en archivos enlazados chocan", () => {
    const error = onlyError({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nPrincipal()\n    escribir 2",
        "/p/lib.clrs": "Principal()\n    escribir 1"
    });

    assert.equal(error.message, "La función «Principal» ya fue declarada en lib.clrs, línea 1.");
});

test("la función duplicada en un mismo archivo conserva su mensaje", () => {
    const { ast } = parseSource("F()\n    retornar 1\nF()\n    retornar 2");

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error => error.message === "La función «F» ya fue declarada."
    );
});

// Errores ---------------------------------------------------------------------------

test("los errores de cada archivo incluido se agrupan en su propia línea", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./a.clrs\"\nincluir \"./b.clrs\"\nescribir faltante",
        "/p/a.clrs": "escribir nada",
        "/p/b.clrs": "retornar 1"
    });

    assert.deepEqual(
        result.errors.map(error => [error.location.startLine, error.code]),
        [[1, "CLRS_INCLUDE_FAILED"], [2, "CLRS_INCLUDE_FAILED"], [3, "CLRS_UNDEFINED_IDENTIFIER"]]
    );
    assert.equal(result.errors[1].message, "En el archivo incluido «./b.clrs»: La instrucción «retornar» solo puede utilizarse dentro de una función.");

    const aggregate = result.toError();

    assert.ok(aggregate instanceof SemanticError);
    assert.equal(aggregate.diagnostics.length, 3);
});

test("si el enlace falla, solo se informan sus errores, pero hay modelo", () => {
    const { result } = analyze({
        "/p/main.clrs": "incluir \"./falta.clrs\"\nescribir Doble(1)"
    });

    assert.equal(result.ok, false);
    assert.deepEqual(result.errors.map(error => error.code), ["CLRS_INCLUDE_NOT_FOUND"]);
    assert.ok(result.semanticModel != null);
});

test("si el archivo analizado no se puede analizar, no hay modelo", () => {
    const { result } = analyze({ "/p/main.clrs": "escribir $" });

    assert.equal(result.ok, false);
    assert.equal(result.semanticModel, null);
    assert.equal(result.errors[0].code, "CLRS_LEXICAL_ERROR");
});

test("collect devuelve los errores sin lanzarlos y analyze los sigue lanzando", () => {
    const { ast } = parseSource("escribir a\nescribir b");
    const { model, errors } = new SemanticAnalyzer().collect(ast);

    assert.ok(model != null);
    assert.deepEqual(errors.map(error => error.code), ["CLRS_UNDEFINED_IDENTIFIER", "CLRS_UNDEFINED_IDENTIFIER"]);
    assert.throws(() => new SemanticAnalyzer().analyze(ast), error => error.diagnostics.length === 2);
});

// Funciones no alcanzables ---------------------------------------------------------

test("un archivo sin Principal ni llamadas en su nivel superior es una biblioteca", () => {
    assert.deepEqual(unusedInSource("F()\n    retornar 1\nG()\n    retornar F()\nx = 3"), []);
    assert.deepEqual(unusedInSource("incluir \"clrs.lib.std\"\nF()\n    retornar 1\nescribir Longitud([1])"), []);
});

test("una llamada global a una función del usuario convierte el archivo en programa", () => {
    assert.deepEqual(unusedInSource("F()\n    retornar 1\nG()\n    retornar 2\nescribir F()"), ["G"]);
    assert.deepEqual(unusedInSource("F()\n    retornar 1\nG()\n    retornar 2\nsi VERDAD\n    x = F()"), ["G"]);
});

test("Principal convierte el archivo en programa", () => {
    assert.deepEqual(unusedInSource("F()\n    retornar 1\nPrincipal()\n    escribir 1"), ["F"]);
});

test("en un programa enlazado solo se revisan las funciones del archivo analizado", () => {
    const { linked, result } = analyze({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nSobra()\n    retornar 0\nPrincipal()\n    escribir Usa()",
        "/p/lib.clrs": "Usa()\n    retornar 1\nNadie()\n    retornar 2"
    });

    assert.deepEqual(unusedFunctions(linked.ast, result.semanticModel), ["Sobra"]);
});

test("el Principal o las llamadas de un archivo incluido no hacen programa al que lo incluye", () => {
    const { linked, result } = analyze({
        "/p/main.clrs": "incluir \"./lib.clrs\"\nSobra()\n    retornar 0",
        "/p/lib.clrs": "Usa()\n    retornar 1\nescribir Usa()\nPrincipal()\n    escribir Usa()"
    });

    assert.deepEqual(unusedFunctions(linked.ast, result.semanticModel), []);
});
