import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { includePathProblem, isLibraryPath } from "../src/ast/core/IncludeNode.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { DiagramDocumentProjection } from "../src/diagram/document/DiagramDocumentProjection.js";
import { FrontendInputError } from "../src/errors/FrontendErrors.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import {
    createIncludeSpecifier, includesSource, resolveIncludedSource, scanIncludeHeader
} from "../src/language/linking/IncludeHeader.js";
import { linkProgram } from "../src/language/linking/ProgramLinker.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { includeProblem } from "../src/semantic/IncludeValidation.js";
import {
    GuiFunctionName, LIBRARY_MODULE_NAMES, MemoryFunctionName, MemoryTypeName, StandardFunctionName, TestingFunctionName
} from "../src/standard-library/LibraryNames.js";
import { CLRSDebugSources } from "../extension/debug/CLRSDebugSources.js";
import { createServices, createSession } from "./support/DiagramHostHarness.js";

/**
 * Las bibliotecas de CLRS se incluyen por su nombre, en la misma cabecera que
 * los archivos. No son archivos: no se buscan en el disco.
 */

const MAIN = "/p/main.clrs";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";

function diagnose(source, { files = {}, sourcePath = MAIN } = {}) {
    return new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(files) })
        .analyze(source, { sourcePath });
}

function compile(source, { files = {}, sourcePath = MAIN, artifactPath = MAIN } = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
    const { ast, semanticModel, sources } = service.prepareSource(source, sourcePath);

    return service.createArtifact(ast, artifactPath, { semanticModel, sources }).generatedCode;
}

function run(code) {
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        input: code, encoding: "utf8", timeout: 60000, windowsHide: true
    });

    assert.equal(execution.status, 0, execution.stderr);
    return execution.stdout.trim().split(/\r?\n/u);
}

// Nombres ----------------------------------------------------------------------------

test("un nombre de biblioteca nunca se confunde con la ruta de un archivo", () => {
    assert.deepEqual(LIBRARY_MODULE_NAMES, ["clrs.lib.std", "clrs.lib.gui", "clrs.lib.tst", "clrs.lib.mem"]);

    for (const name of LIBRARY_MODULE_NAMES) {
        assert.equal(isLibraryPath(name), true);
        assert.equal(includeProblem(name), null);
    }
    for (const name of ["clrs.lib.estandar", "clrs.lib.estándar", "Clrs.lib.std", "biblioteca.std", "std", "clrs.lib.", "clrs.lib.std.mas"]) {
        assert.equal(includeProblem(name), "library", name);
    }
    for (const path of ["./clrs.lib.std", "./a.clrs", "../a.clrs", "/a.clrs", "biblioteca.clrs", "a/b", "C:/a", "", ".", "..", "mi util"]) {
        assert.equal(isLibraryPath(path), false, path);
        assert.equal(includeProblem(path), includePathProblem(path), path);
    }
    assert.equal(includeProblem("biblioteca.clrs"), "prefix");
});

test("las funciones y los tipos de las bibliotecas no comparten nombres", () => {
    const names = [StandardFunctionName, GuiFunctionName, TestingFunctionName, MemoryFunctionName, MemoryTypeName].flatMap(Object.values);

    assert.equal(new Set(names).size, names.length);
});

// Documento --------------------------------------------------------------------------

test("un archivo puede incluir bibliotecas sin estar guardado ni leer el disco", () => {
    const resolver = {
        canonicalize: () => assert.fail("No se busca ningún archivo."),
        read: () => assert.fail("No se lee ningún archivo.")
    };
    const program = "\nescribir Longitud([1, 2])\n";
    const source = `${STD}${GUI}${program}`;

    for (const service of [new LanguageDiagnosticsService(), new LanguageDiagnosticsService({ sourceResolver: resolver })]) {
        for (const sourcePath of [null, MAIN]) {
            const analysis = service.analyze(source, { sourcePath });

            assert.equal(analysis.ok, true);
            assert.deepEqual(analysis.diagnostics, []);
            assert.deepEqual(analysis.dependencies, []);
        }
    }
    assert.deepEqual(run(compile(STD + program, { artifactPath: "sin-guardar.clrs", sourcePath: null })), ["2"]);
});

test("incluir la biblioteca estándar sin usarla no cambia el JavaScript generado", () => {
    const body = "escribir 1\n";

    // La línea en blanco mantiene las ubicaciones.
    assert.equal(compile(STD + body), compile("\n" + body));
});

test("una biblioteca que no existe se informa con las disponibles", () => {
    for (const sourcePath of [null, MAIN]) {
        const { diagnostics } = diagnose("incluir \"clrs.lib.estandar\"\nescribir 1", { sourcePath });

        // Tampoco se pide guardar el archivo: no serviría de nada.
        assert.equal(diagnostics.length, 1);
        assert.equal(diagnostics[0].code, "CLRS_INCLUDE_INVALID_PATH");
        assert.deepEqual(diagnostics[0].data, { kind: "include-path", reason: "library", path: "clrs.lib.estandar" });
        assert.deepEqual(diagnostics[0].location, { startLine: 1, startColumn: 9, endLine: 1, endColumn: 27 });
        assert.equal(
            diagnostics[0].message,
            "No existe la biblioteca «clrs.lib.estandar». Las disponibles son «clrs.lib.std», «clrs.lib.gui», «clrs.lib.tst» y «clrs.lib.mem»; " +
            "para incluir un archivo, escribe su ruta desde «./»."
        );
    }
    assert.throws(() => compile("incluir \"util\"\nescribir 1"), { message: /No existe la biblioteca «util»/u });
});

test("una biblioteca repetida es un error en la segunda línea, haya o no archivos", () => {
    for (const [header, files] of [["", {}], ["incluir \"./util.clrs\"\n", { "/p/util.clrs": "x = 1" }]]) {
        const { diagnostics } = diagnose(`${STD}${header}${GUI}${STD}${STD}escribir 1`, { files });
        const second = header === "" ? 3 : 4;

        assert.deepEqual(
            diagnostics.map(item => [item.code, item.location.startLine, item.message]),
            [second, second + 1].map(line => [
                "CLRS_INCLUDE_DUPLICATE", line, "La biblioteca «clrs.lib.std» ya se incluyó en la línea 1 de la cabecera."
            ])
        );
        assert.equal(diagnostics[0].data.library, "clrs.lib.std");
        assert.throws(() => {
            const compiled = compile(`${header}${STD}${STD}escribir 1`, { files });
            assert.fail(compiled);
        }, { message: /ya se incluyó en la línea/u });
    }
});

test("sin guardar, solo la inclusión de un archivo pide guardar el documento", () => {
    const { diagnostics } = diagnose(`${STD}incluir "./util.clrs"\nescribir 1`, { sourcePath: null });

    assert.deepEqual(diagnostics.map(item => [item.code, item.location.startLine]), [["CLRS_INCLUDE_UNSAVED", 2]]);
    assert.throws(() => compile(`${STD}incluir "./util.clrs"\nescribir 1`, { sourcePath: null }), FrontendInputError);
});

test("el formateador conserva la cabecera", () => {
    const source = `${STD}${GUI}incluir "./util.clrs"\n\nescribir 1\n`;

    assert.equal(new CLRSFormatter().format(source, parseSource(source)), source);
});

// Programa enlazado ------------------------------------------------------------------

test("las bibliotecas se ven igual que los archivos, de forma transitiva", () => {
    const files = {
        "/p/main.clrs": "incluir \"./ventana.clrs\"\nincluir \"./suelto.clrs\"\nescribir 1",
        "/p/ventana.clrs": `${GUI}incluir "./base.clrs"\nv = 1`,
        "/p/base.clrs": `${STD}b = 1`,
        "/p/suelto.clrs": "s = 1"
    };
    const linked = linkProgram({ sourceId: MAIN, resolver: new MemorySourceResolver(files) });
    const libraries = id => [...linked.librariesFrom(`/p/${id}.clrs`)].sort();

    assert.deepEqual(linked.errors, []);
    assert.deepEqual(libraries("base"), ["clrs.lib.std"]);
    assert.deepEqual(libraries("ventana"), ["clrs.lib.gui", "clrs.lib.std"]);
    assert.deepEqual(libraries("main"), ["clrs.lib.gui", "clrs.lib.std"]);
    assert.deepEqual(libraries("suelto"), [], "Un archivo no ve lo que incluye quien lo incluye.");
    assert.deepEqual([...linked.librariesFrom("/p/otro.clrs")], []);
});

test("una biblioteca no es una unidad, una fuente del runtime ni una dependencia", () => {
    const files = { "/p/util.clrs": `${STD}Total(A)\n    retornar Suma(A)` };
    const source = `${STD}incluir "./util.clrs"\n\nescribir Total([1, 2, 3])\n`;
    const linked = linkProgram({ sourceId: MAIN, sourceCode: source, resolver: new MemorySourceResolver(files) });
    const [library, file] = linked.root.includes;

    assert.deepEqual(linked.runtimeSources.names, ["util.clrs", "main.clrs"]);
    assert.deepEqual(linked.dependencies, ["/p/util.clrs"]);
    assert.deepEqual([library.library, library.status, library.targetId], ["clrs.lib.std", "linked", null]);
    assert.deepEqual([file.library, file.status, file.targetId], [null, "linked", "/p/util.clrs"]);
    assert.deepEqual(diagnose(source, { files }).diagnostics, [], "Dos archivos pueden incluir la misma biblioteca.");
    assert.deepEqual(run(compile(source, { files })), ["6"]);
});

test("los problemas de bibliotecas de un archivo incluido se muestran en su inclusión", () => {
    const files = {
        "/p/repite.clrs": `${STD}${STD}r = 1`,
        "/p/inventa.clrs": "incluir \"clrs.lib.red\"\ni = 1"
    };
    const { diagnostics } = diagnose("incluir \"./repite.clrs\"\nincluir \"./inventa.clrs\"\nescribir 1", { files });

    assert.deepEqual(diagnostics.map(item => [item.code, item.location.startLine]), [["CLRS_INCLUDE_FAILED", 1], ["CLRS_INCLUDE_FAILED", 2]]);
    assert.match(diagnostics[0].message, /«\.\/repite\.clrs»: La biblioteca «clrs\.lib\.std» ya se incluyó en la línea 1/u);
    assert.equal(diagnostics[0].related[0].location.startLine, 2);
    assert.match(diagnostics[1].message, /«\.\/inventa\.clrs»: No existe la biblioteca «clrs\.lib\.red»/u);
});

test("el depurador inicia un programa que solo incluye bibliotecas", () => {
    const resolver = new MemorySourceResolver({ "C:/p/main.clrs": `${STD}escribir 1` }, { caseInsensitive: true });
    const sources = new CLRSDebugSources("C:/p/main.clrs", {
        resolver, link: ({ resolver: port }) => linkProgram({ sourceId: "C:/p/main.clrs", resolver: port })
    });

    assert.deepEqual(sources.ids, ["C:/p/main.clrs"]);
});

// Cabecera y diagrama ----------------------------------------------------------------

test("los ayudantes de la cabecera distinguen bibliotecas y archivos", () => {
    // Aunque exista un archivo con ese nombre, la biblioteca no lo señala.
    const resolver = new MemorySourceResolver({ "/p/main.clrs": STD, "/p/clrs.lib.std": "", "/p/biblioteca.clrs": "" });

    assert.deepEqual(scanIncludeHeader(STD + GUI).map(item => item.path), ["clrs.lib.std", "clrs.lib.gui"]);
    assert.equal(resolveIncludedSource(resolver, MAIN, "clrs.lib.std"), null);
    assert.equal(includesSource(resolver, MAIN, "/p/clrs.lib.std"), false);
    assert.equal(createIncludeSpecifier(resolver, MAIN, "/p/biblioteca.clrs").specifier, "./biblioteca.clrs");
});

test("el diagrama muestra el estado de cada biblioteca, también sin guardar", () => {
    const status = (source, isUntitled) => {
        const { includes } = new DiagramDocumentProjection(createServices({}))
            .read(createSession("C:/p/main.clrs", source, { isUntitled })).includes;

        return includes.map(item => [item.name, item.status, item.message == null]);
    };

    for (const isUntitled of [true, false]) {
        assert.deepEqual(status(`${STD}${GUI}escribir 1`, isUntitled), [["clrs.lib.std", "ok", true], ["clrs.lib.gui", "ok", true]]);
        assert.deepEqual(status(`${STD}incluir "clrs.lib.red"\nescribir 1`, isUntitled), [["clrs.lib.std", "ok", true], ["clrs.lib.red", "missing", false]]);
    }
    assert.deepEqual(status(`${STD}incluir "./util.clrs"\nescribir 1`, true), [["clrs.lib.std", "ok", true], ["util.clrs", "error", false]]);
});
