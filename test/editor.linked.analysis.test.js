import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    DocumentAnalysisService,
    getDocumentSourcePath
} from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { tryParseSource } from "../src/language/LanguageFrontend.js";
import { ParsedSources } from "../src/language/linking/ParsedSources.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { normalizeSourcePath, sourcePathKey } from "../src/language/linking/SourcePaths.js";
import { DiagramDocumentProjection } from "../src/diagram/document/DiagramDocumentProjection.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { VSCodeSourceResolver } from "../extension/adapters/VSCodeSourceResolver.js";
import { IncludeDependencyMonitor } from "../extension/adapters/IncludeDependencyMonitor.js";
import { CLRSDebugSources } from "./reference/debug/CLRSDebugSources.js";
import { createVSCodeDiagnostic } from "../extension/adapters/VSCodeDiagnostics.js";
import { CLRSStaticDiagnosticsProvider } from "./reference/providers/StaticDiagnosticsProvider.js";

/**
 * Bloque 6 de `incluir`: el editor analiza un documento con cabecera como
 * programa enlazado, recuerda de qué archivos depende y lo vuelve a analizar
 * cuando uno de ellos cambia.
 */

function createFiles(initial) {
    const files = { ...initial };
    const resolver = {
        canonicalize: path => new MemorySourceResolver(files).canonicalize(path),
        read: sourceId => new MemorySourceResolver(files).read(sourceId)
    };

    return { files, resolver };
}

function createService(resolver, options = {}) {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver: resolver }),
        analyzeCost: () => null,
        ...options
    });
}

function document(text, uri = "file:///p/main.clrs", version = 1) {
    return { uri, version, getText: () => text };
}

const LIB = "Doble(x)\n    retornar x * 2";

// Análisis ---------------------------------------------------------------------------

test("un documento con cabecera se analiza enlazado con sus archivos incluidos", () => {
    const { resolver } = createFiles({ "/p/lib.clrs": LIB });
    const analysis = new LanguageDiagnosticsService({ sourceResolver: resolver })
        .analyze("incluir \"./lib.clrs\"\nescribir Doble(2)", { sourcePath: "/p/main.clrs" });

    assert.equal(analysis.ok, true);
    assert.deepEqual(analysis.diagnostics, []);
    assert.deepEqual(analysis.dependencies, ["/p/lib.clrs"]);
    assert.equal(analysis.linked.rootId, "/p/main.clrs");
    // El AST del documento es el mismo que usa el modelo enlazado.
    assert.equal(analysis.frontend.ast, analysis.linked.root.ast);
    assert.ok(analysis.semanticModel.getSymbol(analysis.frontend.ast.statements[0].expressions[0].identifier) != null);
});

test("un documento sin cabecera conserva el análisis de siempre", () => {
    const analysis = new LanguageDiagnosticsService().analyze("escribir 1", { sourcePath: "/p/main.clrs" });

    assert.equal(analysis.ok, true);
    assert.equal(analysis.linked, null);
    assert.deepEqual(analysis.dependencies, []);
    assert.equal(analysis.frontend.ast.statements[0].location.sourceId, undefined);
});

test("los errores de un archivo incluido llegan con su ubicación real como relacionada", () => {
    const { resolver } = createFiles({ "/p/lib.clrs": "Doble(x)\n    retornar zz" });
    const analysis = new LanguageDiagnosticsService({ sourceResolver: resolver })
        .analyze("incluir \"./lib.clrs\"\nescribir Doble(2)", { sourcePath: "/p/main.clrs" });

    assert.equal(analysis.ok, false);
    assert.ok(analysis.semanticModel != null, "El editor puede navegar aunque haya errores");
    assert.deepEqual(analysis.diagnostics.map(item => [item.code, item.phase, item.location.startLine]), [
        ["CLRS_INCLUDE_FAILED", "link", 1]
    ]);
    assert.deepEqual(analysis.diagnostics[0].related, [{
        message: "El identificador «zz» no está definido.",
        location: { startLine: 2, startColumn: 14, endLine: 2, endColumn: 15, sourceId: "/p/lib.clrs" }
    }]);
    assert.deepEqual(analysis.dependencies, ["/p/lib.clrs"]);
});

test("un archivo que falta también es una dependencia: puede aparecer", () => {
    const { resolver } = createFiles({});
    const analysis = new LanguageDiagnosticsService({ sourceResolver: resolver })
        .analyze("incluir \"./falta.clrs\"\nescribir 1", { sourcePath: "/p/main.clrs" });

    assert.equal(analysis.diagnostics[0].code, "CLRS_INCLUDE_NOT_FOUND");
    assert.deepEqual(analysis.dependencies, ["/p/falta.clrs"]);
});

test("un documento sin guardar que usa incluir pide guardarlo", () => {
    const { resolver } = createFiles({ "/p/lib.clrs": LIB });
    const analysis = new LanguageDiagnosticsService({ sourceResolver: resolver })
        .analyze("escribir 0\n", { sourcePath: null });
    const unsaved = new LanguageDiagnosticsService({ sourceResolver: resolver })
        .analyze("incluir \"./lib.clrs\"\nescribir 1", { sourcePath: null });

    assert.equal(analysis.ok, true);
    assert.equal(unsaved.ok, false);
    assert.equal(unsaved.diagnostics[0].code, "CLRS_INCLUDE_UNSAVED");
    assert.equal(
        unsaved.diagnostics[0].message,
        "Para usar «incluir», guarda primero el archivo: las rutas de los archivos incluidos se calculan desde su carpeta."
    );
    assert.deepEqual(unsaved.diagnostics[0].location, { startLine: 1, startColumn: 9, endLine: 1, endColumn: 20 });
});

test("sin poder enlazar, las rutas mal escritas de la cabecera se informan primero", () => {
    const analysis = new LanguageDiagnosticsService()
        .analyze("incluir \"./bien.clrs\"\nincluir \"mal.clrs\"\nescribir 1", { sourcePath: null });

    assert.deepEqual(
        analysis.diagnostics.map(item => [item.code, item.location.startLine]),
        [["CLRS_INCLUDE_INVALID_PATH", 2], ["CLRS_INCLUDE_UNSAVED", 1]]
    );
});

test("sin resolutor de fuentes, el documento con cabecera lo indica", () => {
    const analysis = new LanguageDiagnosticsService()
        .analyze("incluir \"./lib.clrs\"", { sourcePath: "/p/main.clrs" });

    assert.equal(analysis.diagnostics[0].code, "CLRS_INCLUDE_UNAVAILABLE");
});

// Rutas de los documentos --------------------------------------------------------------

test("la ruta de un documento sale de su URI de archivo o de su ruta explícita", () => {
    assert.equal(getDocumentSourcePath({ uri: "file:///c%3A/Usuarios/ana/main.clrs" }), "c:/Usuarios/ana/main.clrs");
    assert.equal(getDocumentSourcePath({ uri: "file:///C:/p/mi%20archivo.clrs" }), "C:/p/mi archivo.clrs");
    assert.equal(getDocumentSourcePath({ uri: "file:///home/ana/main.clrs" }), "/home/ana/main.clrs");
    assert.equal(getDocumentSourcePath({ uri: { scheme: "file", fsPath: "c:\\p\\main.clrs" } }), "c:\\p\\main.clrs");
    assert.equal(getDocumentSourcePath({ uri: { scheme: "untitled", fsPath: "Untitled-1" } }), null);
    assert.equal(getDocumentSourcePath({ uri: "untitled:Untitled-1" }), null);
    assert.equal(getDocumentSourcePath({ uri: "file:///p/x.clrs", sourcePath: "/q/y.clrs" }), "/q/y.clrs");
});

test("sourcePathKey compara rutas de Windows sin distinguir mayúsculas", () => {
    assert.equal(sourcePathKey("c:\\P\\Lib.clrs"), sourcePathKey("C:/p/lib.clrs"));
    assert.notEqual(sourcePathKey("/p/Lib.clrs"), sourcePathKey("/p/lib.clrs"));
    assert.equal(sourcePathKey("lib.clrs"), null);
});

// Servicio de documentos -----------------------------------------------------------------

test("el resultado del documento recuerda su ruta, el programa enlazado y sus dependencias", () => {
    const { resolver } = createFiles({ "/p/lib.clrs": LIB });
    const snapshot = createService(resolver).analyzeDocument(document("incluir \"./lib.clrs\"\nescribir Doble(2)"));

    assert.equal(snapshot.ok, true);
    assert.equal(snapshot.sourcePath, "/p/main.clrs");
    assert.equal(snapshot.linked.rootId, "/p/main.clrs");
    assert.deepEqual(snapshot.dependencies, ["/p/lib.clrs"]);
    assert.equal(snapshot.ast, snapshot.linked.root.ast);
});

test("cambiar un archivo incluido descarta el resultado y avisa a los oyentes", () => {
    const { files, resolver } = createFiles({ "/p/lib.clrs": LIB });
    const service = createService(resolver);
    const main = document("incluir \"./lib.clrs\"\nescribir Doble(2)");
    const other = document("escribir 1", "file:///p/otro.clrs");
    const invalidated = [];

    service.onDidInvalidate(keys => invalidated.push(keys));
    assert.equal(service.analyzeDocument(main).ok, true);
    service.analyzeDocument(other);

    files["/p/lib.clrs"] = "Doble(x)\n    retornar zz";

    assert.deepEqual(service.invalidateSource("/p/lib.clrs"), ["file:///p/main.clrs"]);
    assert.deepEqual(invalidated, [["file:///p/main.clrs"]]);
    assert.equal(service.peek("file:///p/otro.clrs") != null, true);

    const again = service.analyzeDocument(main);

    assert.equal(again.ok, false);
    assert.equal(again.diagnostics[0].code, "CLRS_INCLUDE_FAILED");
    assert.deepEqual(service.invalidateSource("/p/nada.clrs"), []);
    assert.deepEqual(service.invalidateSource("relativa.clrs"), []);
});

test("crear el archivo que faltaba vuelve a analizar el documento sin errores", () => {
    const { files, resolver } = createFiles({});
    const service = createService(resolver);
    const main = document("incluir \"./lib.clrs\"\nescribir Doble(2)");

    assert.equal(service.analyzeDocument(main).diagnostics[0].code, "CLRS_INCLUDE_NOT_FOUND");

    files["/p/lib.clrs"] = LIB;
    service.invalidateSource("/p/lib.clrs");

    assert.equal(service.analyzeDocument(main).ok, true);
});

test("en Windows, la ruta del cambio se compara sin distinguir mayúsculas", () => {
    const { resolver } = createFiles({ "C:/P/lib.clrs": LIB });
    const service = createService(resolver);

    service.analyzeDocument(document("incluir \"./lib.clrs\"\nescribir 1", "file:///C:/P/main.clrs"));

    assert.deepEqual(service.invalidateSource("c:\\p\\LIB.clrs"), ["file:///C:/P/main.clrs"]);
});

test("las dependencias se conservan aunque la caché descarte el resultado", () => {
    const { resolver } = createFiles({ "/p/lib.clrs": LIB });
    const service = createService(resolver, { maximumSnapshots: 1 });

    service.analyzeDocument(document("incluir \"./lib.clrs\"\nescribir 1"));
    service.analyzeDocument(document("escribir 2", "file:///p/otro.clrs"));

    assert.equal(service.peek("file:///p/main.clrs"), null);
    assert.deepEqual(service.invalidateSource("/p/lib.clrs"), ["file:///p/main.clrs"]);
});

test("el conjunto de dependencias avisa cuando cambia y se vacía al cerrar el documento", () => {
    const { resolver } = createFiles({ "/p/lib.clrs": LIB, "/p/mat.clrs": "x = 1" });
    const service = createService(resolver);
    const seen = [];

    const main = { uri: "file:///p/main.clrs", version: 1, text: "incluir \"./lib.clrs\"\nescribir 1", getText() { return this.text; } };

    service.onDidChangeDependencies(paths => seen.push([...paths].sort()));
    service.analyzeDocument(main);
    // Otra revisión con las mismas dependencias no avisa.
    main.version = 2;
    main.text = "incluir \"./lib.clrs\"\nescribir 2";
    service.analyzeDocument(main);
    main.version = 3;
    main.text = "incluir \"./lib.clrs\"\nincluir \"./mat.clrs\"\nescribir 1";
    service.analyzeDocument(main);
    service.invalidate("file:///p/main.clrs");

    assert.deepEqual(seen, [["/p/lib.clrs"], ["/p/lib.clrs", "/p/mat.clrs"], []]);
    assert.deepEqual(service.dependencies, []);
});

// Diagrama ---------------------------------------------------------------------------------

test("el diagrama de un documento con cabecera cruza el protocolo de la vista", () => {
    const { resolver } = createFiles({ "/p/lib.clrs": LIB });
    const service = createService(resolver);

    for (const text of [
        "incluir \"./lib.clrs\"\nPrincipal()\n    escribir Doble(2)",
        "incluir \"./lib.clrs\"\nescribir nada",
        "incluir \"./falta.clrs\"\nescribir 1",
        // Un diagnóstico semántico con datos de corrección, también sin cabecera.
        "para i = 1 hasta 3 paso 0\n    escribir i"
    ]) {
        const doc = document(text);
        const session = {
            document: doc,
            version: 1,
            getSource: () => text,
            getSourceOrigin: () => null,
            isWholeDocument: () => true
        };
        const capture = new DiagramDocumentProjection({ documentAnalysisService: service }).read(session);
        const message = createVisualizationMessage("diagram", "host_to_webview", {
            type: "diagram-model",
            projection: capture.presentation,
            sourceOrigin: null,
            documentVersion: 1,
            wholeDocument: true,
            selection: null
        });

        assert.doesNotThrow(
            () => decodeVisualizationMessage("diagram", "host_to_webview", JSON.parse(JSON.stringify(message))),
            text
        );
        service.invalidate("file:///p/main.clrs");
    }
});

// Extensión ---------------------------------------------------------------------------------

function createFakeVSCode(textDocuments = []) {
    const handlers = { change: [], close: [], open: [], save: [] };
    const watchers = [];
    const register = name => handler => {
        handlers[name].push(handler);
        return { dispose: () => handlers[name].splice(handlers[name].indexOf(handler), 1) };
    };

    class Range {
        constructor(startLine, startCharacter, endLine, endCharacter) {
            this.start = { line: startLine, character: startCharacter };
            this.end = { line: endLine, character: endCharacter };
        }
    }

    const api = {
        Range,
        Diagnostic: class {
            constructor(range, message, severity) {
                Object.assign(this, { range, message, severity });
            }
        },
        DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
        DiagnosticRelatedInformation: class {
            constructor(location, message) {
                Object.assign(this, { location, message });
            }
        },
        Location: class {
            constructor(uri, range) {
                Object.assign(this, { uri, range });
            }
        },
        Uri: { file: path => ({ scheme: "file", fsPath: path, toString: () => "file://" + path }) },
        RelativePattern: class {
            constructor(base, pattern) {
                Object.assign(this, { base, pattern });
            }
        },
        languages: {
            createDiagnosticCollection() {
                const entries = new Map();

                return {
                    set: (uri, items) => entries.set(uri.toString(), items),
                    get: uri => entries.get(uri.toString()),
                    delete: uri => entries.delete(uri.toString()),
                    clear: () => entries.clear(),
                    dispose() {}
                };
            }
        },
        workspace: {
            textDocuments,
            onDidChangeTextDocument: register("change"),
            onDidCloseTextDocument: register("close"),
            onDidOpenTextDocument: register("open"),
            onDidSaveTextDocument: register("save"),
            createFileSystemWatcher(pattern) {
                const watcher = { pattern, disposed: false, listeners: {} };
                const on = name => listener => {
                    watcher.listeners[name] = listener;
                    return { dispose() {} };
                };

                Object.assign(watcher, {
                    onDidChange: on("change"),
                    onDidCreate: on("create"),
                    onDidDelete: on("delete"),
                    dispose() { watcher.disposed = true; }
                });
                watchers.push(watcher);

                return watcher;
            }
        }
    };

    return { api, handlers, watchers };
}

function vscodeDocument(path, text, { languageId = "clrs-es", version = 1 } = {}) {
    return {
        uri: { scheme: "file", fsPath: path, toString: () => "file://" + path.replaceAll("\\", "/") },
        languageId,
        version,
        isClosed: false,
        getText: () => text,
        get lineCount() { return text.split("\n").length; },
        lineAt: line => ({ text: text.split("\n")[line] ?? "" })
    };
}

test("el resolutor del editor lee el buffer abierto y, si no, el disco", () => {
    const open = vscodeDocument("c:\\p\\lib.clrs", "Doble(x)\n    retornar x * 3");
    const fake = createFakeVSCode([open]);
    const disk = {
        canonicalize: path => path.toLowerCase().endsWith(".clrs") ? path : null,
        read: sourceId => `disco:${sourceId}`
    };
    const resolver = new VSCodeSourceResolver({ vscodeApi: fake.api, diskResolver: disk });

    assert.equal(resolver.canonicalize("C:/p/lib.clrs"), "C:/p/lib.clrs");
    assert.equal(resolver.read("C:/P/LIB.clrs"), "Doble(x)\n    retornar x * 3");
    assert.equal(resolver.read("C:/p/otro.clrs"), "disco:C:/p/otro.clrs");

    open.isClosed = true;
    assert.equal(resolver.read("C:/p/lib.clrs"), "disco:C:/p/lib.clrs");
});

test("en un proyecto abierto por un enlace, cada archivo conserva la ruta del editor", t => {
    const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "clrs-enlace-")));
    const [project, link] = ["proyecto", "enlace"].map(name => join(folder, name));

    t.after(() => {
        rmSync(link, { recursive: false, force: true });
        rmSync(folder, { recursive: true, force: true });
    });
    mkdirSync(project);
    // En Windows, una unión no necesita permisos de administrador.
    symlinkSync(project, link, "junction");
    writeFileSync(join(project, "lib.clrs"), "Doble(x)\n    retornar x * 2");
    writeFileSync(join(folder, "comun.clrs"), "base = 1");

    const text = "incluir \"./lib.clrs\"\nincluir \"../comun.clrs\"\nx = Doble(base)\nescribir x";
    const main = vscodeDocument(join(link, "main.clrs"), text);
    const library = vscodeDocument(join(link, "lib.clrs"), "Doble(x)\n    // sin guardar\n    retornar x * 3");
    const pathOf = path => normalizeSourcePath(path);

    writeFileSync(join(project, "main.clrs"), text);

    // Con la carpeta abierta y con un archivo suelto.
    for (const folders of [[{ uri: { scheme: "file", fsPath: link } }], []]) {
        const fake = createFakeVSCode([main, library]);

        fake.api.workspace.workspaceFolders = folders;

        const resolver = new VSCodeSourceResolver({ vscodeApi: fake.api });
        const linked = new LanguageDiagnosticsService({ sourceResolver: resolver })
            .analyze(text, { sourcePath: main.uri.fsPath }).linked;

        assert.deepEqual(linked.errors, []);
        assert.equal(linked.rootId, pathOf(join(link, "main.clrs")));
        // «../» sube desde la carpeta real, como hace el sistema.
        assert.deepEqual(linked.dependencies, [pathOf(join(link, "lib.clrs")), pathOf(join(folder, "comun.clrs"))]);
        assert.match(linked.unit(pathOf(join(link, "lib.clrs"))).sourceCode, /sin guardar/u, "Lee lo que hay en el editor");
        // La CLI ejecuta lo guardado; las rutas son las mismas.
        assert.equal(resolver.saved.canonicalize(pathOf(join(link, "lib.clrs"))), pathOf(join(link, "lib.clrs")));
        assert.doesNotMatch(resolver.saved.read(pathOf(join(link, "lib.clrs"))), /sin guardar/u);
        assert.equal(resolver.canonicalize(pathOf(join(link, "nada.clrs"))), null);

        // El depurador reconoce el breakpoint y abre el archivo por esa misma ruta.
        const sources = new CLRSDebugSources(main.uri.fsPath, { resolver: resolver.saved });
        const { sourceIndex } = sources.lookup(library.uri.fsPath);

        assert.equal(pathOf(sources.pathOf(sourceIndex)), pathOf(library.uri.fsPath));
        assert.deepEqual(sources.lookup(main.uri.fsPath), { sourceIndex: null });
    }
});

test("un archivo incluido sólo se vuelve a analizar cuando cambia", () => {
    const { files, resolver } = createFiles({ "/p/lib.clrs": LIB });
    const parsed = [];
    const service = new LanguageDiagnosticsService({ sourceResolver: resolver });

    service.parsedSources = new ParsedSources((sourceCode, options) => {
        parsed.push(options.sourceId);
        return tryParseSource(sourceCode, options);
    });

    const analyze = line => service.analyze(`incluir "./lib.clrs"\nescribir Doble(${line})`, { sourcePath: "/p/main.clrs" });

    assert.deepEqual([analyze(1).ok, analyze(2).ok, analyze("zz").ok, analyze(3).ok], [true, true, false, true]);
    assert.deepEqual(parsed, ["/p/lib.clrs"]);

    files["/p/lib.clrs"] = "Triple(x)\n    retornar x * 3";
    assert.equal(analyze(1).ok, false);
    assert.deepEqual(parsed, ["/p/lib.clrs", "/p/lib.clrs"]);
});

test("el monitor vigila cada archivo incluido, también fuera del workspace", () => {
    const fake = createFakeVSCode();
    const invalidated = [];
    let notify = null;
    const service = {
        dependencies: ["C:/p/lib.clrs"],
        invalidateSource: path => invalidated.push(path),
        onDidChangeDependencies(listener) {
            notify = listener;
            return { dispose() {} };
        }
    };
    const monitor = new IncludeDependencyMonitor({ vscodeApi: fake.api, documentAnalysisService: service }).start();

    assert.equal(fake.watchers.length, 1);
    assert.equal(fake.watchers[0].pattern.base.fsPath, "C:/p/");
    assert.equal(fake.watchers[0].pattern.pattern, "lib.clrs");

    fake.watchers[0].listeners.change();
    fake.watchers[0].listeners.delete();
    notify(["C:/p/lib.clrs", "D:/comun/mat.clrs"]);
    assert.equal(fake.watchers.length, 2);
    fake.watchers[1].listeners.create();

    notify(["D:/comun/mat.clrs"]);
    assert.equal(fake.watchers[0].disposed, true);
    assert.equal(fake.watchers[1].disposed, false);

    fake.handlers.change[0]({ document: vscodeDocument("c:\\p\\lib.clrs", "") });
    fake.handlers.close[0](vscodeDocument("c:\\p\\lib.clrs", ""));
    fake.handlers.change[0]({ document: { uri: { scheme: "untitled" } } });

    assert.deepEqual(invalidated, [
        "C:/p/lib.clrs",
        "C:/p/lib.clrs",
        "D:/comun/mat.clrs",
        "c:\\p\\lib.clrs",
        "c:\\p\\lib.clrs"
    ]);

    monitor.dispose();
    assert.equal(fake.watchers[1].disposed, true);
    assert.equal(fake.handlers.change.length, 0);
});

test("el diagnóstico de VS Code enlaza la ubicación real del error en el archivo incluido", () => {
    const fake = createFakeVSCode();
    const item = createVSCodeDiagnostic(fake.api, vscodeDocument("C:/p/main.clrs", "incluir \"./lib.clrs\""), {
        code: "CLRS_INCLUDE_FAILED",
        message: "En el archivo incluido «./lib.clrs»: El identificador «zz» no está definido.",
        phase: "link",
        severity: "error",
        location: { startLine: 1, startColumn: 9, endLine: 1, endColumn: 20, sourceId: "C:/p/main.clrs" },
        related: [{
            message: "El identificador «zz» no está definido.",
            location: { startLine: 2, startColumn: 14, endLine: 2, endColumn: 15, sourceId: "C:/p/lib.clrs" }
        }]
    });

    assert.equal(item.relatedInformation.length, 1);
    assert.equal(item.relatedInformation[0].message, "El identificador «zz» no está definido.");
    assert.equal(item.relatedInformation[0].location.uri.fsPath, "C:/p/lib.clrs");
    assert.deepEqual(item.relatedInformation[0].location.range.start, { line: 1, character: 13 });
    assert.deepEqual(item.relatedInformation[0].location.range.end, { line: 1, character: 15 });
});

test("cuando cambia un archivo incluido, los diagnósticos del documento se actualizan", async () => {
    const files = { "C:/p/lib.clrs": LIB };
    const resolver = {
        canonicalize: path => new MemorySourceResolver(files).canonicalize(path),
        read: sourceId => new MemorySourceResolver(files).read(sourceId)
    };
    const main = vscodeDocument("C:\\p\\main.clrs", "incluir \"./lib.clrs\"\nescribir Doble(2)");
    const fake = createFakeVSCode([main]);
    const diagnosticsService = new LanguageDiagnosticsService({ sourceResolver: resolver });
    const service = new DocumentAnalysisService({ languageDiagnosticsService: diagnosticsService, analyzeCost: () => null });
    const provider = new CLRSStaticDiagnosticsProvider({
        vscodeApi: fake.api,
        diagnosticsService,
        documentAnalysisService: service,
        languageId: "clrs-es",
        debounceMs: 0
    });
    const monitor = new IncludeDependencyMonitor({ vscodeApi: fake.api, documentAnalysisService: service }).start();

    provider.start();
    await provider.refresh(main);
    assert.deepEqual(provider.collection.get(main.uri), []);
    assert.equal(fake.watchers.length, 1);

    files["C:/p/lib.clrs"] = "Doble(x)\n    retornar zz";
    fake.watchers[0].listeners.change();

    // La nueva publicación llega tras el debounce y el análisis; con la suite
    // en paralelo puede tardar, así que se espera el resultado, no un tiempo fijo.
    const deadline = Date.now() + 10000;

    while ((provider.collection.get(main.uri)?.length ?? 0) === 0 && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }

    const published = provider.collection.get(main.uri);

    assert.equal(published.length, 1);
    assert.equal(published[0].code, "CLRS_INCLUDE_FAILED");
    assert.equal(published[0].relatedInformation[0].location.uri.fsPath, "C:/p/lib.clrs");

    monitor.dispose();
    provider.dispose();
    service.dispose();
});
