import test from "node:test";
import assert from "node:assert/strict";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { createIncludeSpecifier, resolveIncludedSource, scanIncludeHeader } from "../src/language/linking/IncludeHeader.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { NodeSourceResolver } from "../src/infrastructure/sources/NodeSourceResolver.js";
import { planIncludeAddition, planIncludeRemoval } from "../src/diagram/editing/DiagramIncludeEdits.js";
import { createVisualizationMessage } from "../src/api/shared/webview.js";
import { DiagramDocumentSession } from "../extension/adapters/DiagramDocumentSession.js";
import { VSCodeDiagramHost } from "../extension/adapters/VSCodeDiagramHost.js";
import { WebviewBridge } from "../frontend/src/extension/Bridge.js";
import { DiagramModelStore } from "../frontend/src/state/DiagramModelStore.js";
import { countArguments, describeCall, getCallSuggestions } from "../frontend/src/editor/DiagramCallCatalog.js";
import { applyPlan, createController, createServices, createSession, settle } from "./support/DiagramHostHarness.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { createAnalysisService, planFromProjection, readProjection } from "./support/ProgramReader.js";

/**
 * Bloque 10 de `incluir`: el diagramador conoce los archivos incluidos y sus
 * funciones, edita la cabecera y pasa de un archivo a otro en el mismo panel.
 */

const LIB = "Doble(x)\n    retornar x * 2\n\nSumar(A[], n)\n    retornar A[0] + n\n";
const MAIN = "incluir \"./lib/util.clrs\"\n\nPropia()\n    retornar Doble(1)\n\nescribir Propia()\n";

const add = (source, path = "./z.clrs") =>
    applyPlan(source, planIncludeAddition({ sourceCode: source, path, documentVersion: 1 }));
const remove = (source, index, path) =>
    applyPlan(source, planIncludeRemoval({ sourceCode: source, index, path, documentVersion: 1 }));
const paths = source => scanIncludeHeader(source).map(include => include.path);

// Cabecera ----------------------------------------------------------------------------

test("la cabecera se lee del texto igual que la entiende el parser", () => {
    for (const source of [
        "",
        MAIN,
        "// nota con incluir \"./no.clrs\"\nincluir \"./a.clrs\" // util\n/* x */ incluir \"mal.txt\"\nescribir 1",
        "incluir \"./a.clrs\"\nincluir \"./b//c.clrs\"\nescribir \"incluir\"",
        "incluirX = 1",
        "Principal()\n    escribir \"incluir\""
    ]) {
        assert.deepEqual(
            paths(source),
            parseSource(source).ast.includes.map(include => include.path.value),
            source
        );
    }
});

test("la cabecera se lee aunque el resto del archivo tenga errores", () => {
    assert.deepEqual(paths("incluir \"./a.clrs\"\nincluir \"./b.clrs\"\nsi x >\n    $"), ["./a.clrs", "./b.clrs"]);
    assert.deepEqual(paths("incluir \"./a.clrs\"\nincluir mal\nincluir \"./b.clrs\""), ["./a.clrs"]);
    // Dos en una línea son un error, pero se muestran para poder corregirlo.
    assert.deepEqual(paths("incluir \"./a.clrs\" incluir \"./b.clrs\""), ["./a.clrs", "./b.clrs"]);
});

test("una inclusión nueva va al final de la lista y conserva los comentarios", () => {
    assert.equal(add("incluir \"./a.clrs\"\n\nescribir 1\n"), "incluir \"./a.clrs\"\nincluir \"./z.clrs\"\n\nescribir 1\n");
    assert.equal(add("incluir \"./a.clrs\" // util\nescribir 1\n"), "incluir \"./a.clrs\" // util\nincluir \"./z.clrs\"\nescribir 1\n");
    assert.equal(add("incluir \"./a.clrs\" escribir 1\n"), "incluir \"./a.clrs\"\nincluir \"./z.clrs\"\nescribir 1\n");
    assert.equal(add("incluir \"./a.clrs\" /* x\n y */\n"), "incluir \"./a.clrs\"\nincluir \"./z.clrs\"\n/* x\n y */\n");
    assert.equal(add("incluir \"./a.clrs\"\r\nescribir 1\r\n"), "incluir \"./a.clrs\"\r\nincluir \"./z.clrs\"\r\nescribir 1\r\n");
});

test("la primera inclusión crea la cabecera al inicio, después de la presentación del archivo", () => {
    assert.equal(add(""), "incluir \"./z.clrs\"\n");
    assert.equal(add("escribir 1\n"), "incluir \"./z.clrs\"\n\nescribir 1\n");
    // Un comentario pegado al código es del código; uno separado, del archivo.
    assert.equal(add("// Duplica\nF()\n    retornar 1\n"), "incluir \"./z.clrs\"\n\n// Duplica\nF()\n    retornar 1\n");
    assert.equal(add("/* Curso */\n\n// Duplica\nescribir 1\n"), "/* Curso */\n\nincluir \"./z.clrs\"\n\n// Duplica\nescribir 1\n");
});

test("quitar una inclusión deshace agregarla y no toca las demás", () => {
    for (const source of ["", "escribir 1\n", "// Curso\n\nescribir 1\n", "incluir \"./a.clrs\"\n\nescribir 1\n"]) {
        const added = add(source);

        assert.equal(remove(added, paths(added).length - 1, "./z.clrs"), source);
    }

    assert.equal(remove("incluir \"./a.clrs\" // util\nincluir \"./b.clrs\"\nescribir 1\n", 0, "./a.clrs"), "incluir \"./b.clrs\"\nescribir 1\n");
    assert.equal(remove("incluir \"./a.clrs\" incluir \"./b.clrs\"\n", 1, "./b.clrs"), "incluir \"./a.clrs\"\n");
    assert.equal(remove("incluir \"./a.clrs\"\n\nsi x >\n", 0, "./a.clrs"), "si x >\n");
});

test("quitar exige que la posición siga teniendo la ruta mostrada", () => {
    for (const [index, path] of [[0, "./otro.clrs"], [3, "./a.clrs"]]) {
        assert.throws(
            () => planIncludeRemoval({ sourceCode: "incluir \"./a.clrs\"", index, path, documentVersion: 1 }),
            error => error.code === "CLRS_DIAGRAM_EDIT_STALE_DOCUMENT"
        );
    }
});

// Rutas --------------------------------------------------------------------------------

test("la ruta que se escribe siempre es relativa y vuelve al mismo archivo", () => {
    const resolver = new MemorySourceResolver({
        "C:/curso/tema/main.clrs": "", "C:/curso/tema/lib/util.clrs": "", "C:/curso/comun/mat.clrs": "", "C:/raiz.clrs": ""
    }, { caseInsensitive: true });
    const from = "c:\\Curso\\Tema\\main.clrs";

    for (const [picked, expected] of [
        ["c:\\curso\\tema\\lib\\util.clrs", "./lib/util.clrs"],
        ["C:\\curso\\comun\\mat.clrs", "../comun/mat.clrs"],
        ["C:\\raiz.clrs", "../../raiz.clrs"]
    ]) {
        const result = createIncludeSpecifier(resolver, from, picked);

        assert.equal(result.specifier, expected);
        assert.equal(resolveIncludedSource(resolver, from, expected), result.sourceId);
    }
});

test("no se puede elegir otra unidad, el propio archivo ni algo que no sea .clrs", () => {
    const resolver = new MemorySourceResolver({
        "C:/p/main.clrs": "", "C:/p/notas.txt": "", "D:/x.clrs": "", "/x.clrs": ""
    });
    const problem = picked => createIncludeSpecifier(resolver, "C:/p/main.clrs", picked).problem;

    assert.equal(problem("D:\\x.clrs"), "drive");
    assert.equal(problem("\\\\servidor\\x.clrs"), "drive");
    assert.equal(problem("C:\\p\\main.clrs"), "self");
    assert.equal(problem("C:\\p\\nada.clrs"), "missing");
    assert.equal(problem("C:\\p\\notas.txt"), "path");
});

test("una unidad de red asignada conserva su letra como identidad", () => {
    const resolver = new NodeSourceResolver({
        realpath: () => "\\\\servidor\\curso\\Util.clrs",
        logicalPath: path => path.replaceAll("/", "\\"),
        stat: () => ({ isFile: () => true })
    });

    assert.equal(resolver.canonicalize("Z:/Util.clrs"), "Z:/Util.clrs");
});

// Proyección ----------------------------------------------------------------------------

function project(services, text, options) {
    return readProjection(createSession("C:/p/main.clrs", text, options), services);
}

test("la vista recibe las inclusiones directas y las funciones que puede llamar", () => {
    const { includes } = project(
        createServices({ "C:/p/lib/util.clrs": "incluir \"./base.clrs\"\n" + LIB, "C:/p/lib/base.clrs": "Base()\n    retornar 1" }),
        MAIN + "\nPrincipal()\n    escribir 1\n"
    );

    assert.equal(includes.editable, true);
    assert.deepEqual(includes.includes, [
        { index: 0, path: "./lib/util.clrs", name: "util.clrs", library: false, status: "ok", message: null }
    ]);
    // También las que llegan por medio de otro archivo; Principal no se llama.
    assert.deepEqual(includes.functions, [
        { name: "Base", parameters: [], file: "lib/base.clrs" },
        { name: "Doble", parameters: ["x"], file: "lib/util.clrs" },
        { name: "Sumar", parameters: ["A[]", "n"], file: "lib/util.clrs" },
        { name: "Propia", parameters: [], file: null }
    ]);
});

test("cada inclusión tiene su estado y el motivo", () => {
    const { includes, presentation } = project(
        createServices({ "C:/p/bien.clrs": "x = 1", "C:/p/mal.clrs": "escribir $" }),
        ["./bien.clrs", "./falta.clrs", "./mal.clrs", "sin-prefijo.clrs", "./bien.clrs"]
            .map(path => `incluir "${path}"`).join("\n") + "\nescribir 1"
    );

    assert.deepEqual(includes.includes.map(item => item.status), ["ok", "missing", "error", "error", "error"]);
    assert.match(includes.includes[1].message, /No se encontró el archivo/u);
    assert.match(includes.includes[2].message, /Carácter no reconocido/u);
    assert.match(includes.includes[4].message, /ya se incluyó/u);
    // Antes estos errores no llegaban al diagrama. No impiden dibujarlo.
    assert.equal(presentation.status, "ready");
    assert.ok(presentation.semanticDiagnostics.length >= 3);

    // Un error dentro del archivo incluido también marca su inclusión.
    const semantic = project(createServices({ "C:/p/mal.clrs": "escribir nada" }), "incluir \"./mal.clrs\"").includes;

    assert.equal(semantic.includes[0].status, "error");
    assert.match(semantic.includes[0].message, /«nada» no está definido/u);
});

test("con errores de sintaxis se conserva la lista, sin revisar", () => {
    const capture = project(createServices({ "C:/p/lib/util.clrs": LIB }), "incluir \"./lib/util.clrs\"\nsi x >\n");

    assert.equal(capture.presentation.status, "error");
    assert.deepEqual(capture.includes.includes.map(item => [item.path, item.status]), [["./lib/util.clrs", "unchecked"]]);
});

test("un documento sin guardar explica por qué no se enlaza y un fragmento no se edita", () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const unsaved = project(services, MAIN, { isUntitled: true }).includes;

    assert.equal(unsaved.includes[0].status, "error");
    assert.match(unsaved.includes[0].message, /guarda primero el archivo/u);
    assert.deepEqual(project(services, "escribir 1", { wholeDocument: false }).includes, {
        editable: false, includes: [], functions: [], libraries: [], linkable: []
    });
});

test("una función nueva no puede llamarse como una incluida", () => {
    const capture = project(createServices({ "C:/p/lib/util.clrs": LIB }), MAIN);
    const create = identifier => planFromProjection(capture, {
        expectedDocumentVersion: capture.documentVersion,
        intent: {
            schemaVersion: 1, operation: "create-function", identityId: "document:functions",
            figure: "function-declaration", values: { identifier, parameters: "" }
        }
    });

    assert.throws(() => create("Doble"), /Ya existe una función llamada «Doble» en lib\/util\.clrs, un archivo incluido\./u);
    assert.deepEqual(paths(applyPlan(MAIN, create("Nueva"))), ["./lib/util.clrs"]);
});

// Controlador -----------------------------------------------------------------------------

test("agregar un archivo escribe su ruta relativa y actualiza la lista", async () => {
    const services = createServices({ "C:/p/main.clrs": "", "C:/p/lib/util.clrs": LIB, "C:/comun.clrs": "Comun()\n    retornar 1" });
    const session = createSession("C:/p/main.clrs", MAIN);
    let picked = "c:\\comun.clrs";
    const context = createController(session, services, { host: { pickIncludeFile: async () => picked } });

    await context.send({ type: "webview-ready" });
    await context.send({ type: "include-add", documentVersion: session.version });

    assert.deepEqual(context.failures, []);
    assert.deepEqual(paths(session.getSource()), ["./lib/util.clrs", "../comun.clrs"]);
    assert.deepEqual(context.infos, ["Se incluyó «comun.clrs»."]);
    assert.deepEqual(context.last("diagram-includes").includes.map(item => item.status), ["ok", "ok"]);
    assert.ok(context.last("diagram-includes").functions.some(item => item.name === "Comun" && item.file === "../comun.clrs"));

    // El mismo archivo, ya incluido con otra escritura de la ruta.
    picked = "C:\\P\\LIB\\util.clrs";
    await context.send({ type: "include-add", documentVersion: session.version });
    assert.match(context.failures.at(-1).message, /ya está incluido/u);

    picked = "D:\\otra.clrs";
    await context.send({ type: "include-add", documentVersion: session.version });
    assert.match(context.failures.at(-1).message, /está en otra unidad/u);

    picked = null;
    await context.send({ type: "include-add", documentVersion: session.version });
    assert.equal(context.failures.length, 2, "Cancelar no es un error.");
    assert.equal(context.applied.length, 1);
});

test("quitar una inclusión la borra del código y muestra los errores que deja", async () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const session = createSession("C:/p/main.clrs", MAIN);
    const context = createController(session, services);

    await context.send({ type: "webview-ready" });
    await context.send({ type: "include-remove", documentVersion: session.version, index: 0, path: "./lib/util.clrs" });

    assert.deepEqual(paths(session.getSource()), []);
    assert.deepEqual(context.last("diagram-includes").includes, []);
    assert.match(context.last("diagram-model").projection.semanticDiagnostics[0].message, /«Doble» no está definido/u);
});

test("sin confianza, sin guardar o en un fragmento la cabecera no cambia", async () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const denied = { check: () => null, require() { throw new Error("restringido"); } };
    let picks = 0;
    const host = { pickIncludeFile: async () => { picks += 1; return "C:\\p\\lib\\util.clrs"; } };

    for (const [options, controller] of [
        [{}, { capabilities: denied }],
        [{ isUntitled: true }, {}],
        [{ wholeDocument: false }, {}]
    ]) {
        const session = createSession("C:/p/main.clrs", "escribir 1", options);
        const context = createController(session, services, { host, controller });

        await context.send({ type: "webview-ready" });
        await context.send({ type: "include-add", documentVersion: session.version });
        assert.equal(context.failures.length, 1);
        assert.equal(context.applied.length, 0);
    }

    assert.equal(picks, 0, "No se abre el explorador si no se puede incluir.");
});

test("abrir una inclusión enlaza el mismo panel con ese archivo", async () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const session = createSession("C:/p/main.clrs", MAIN);
    const library = createSession("C:/p/lib/util.clrs", LIB);
    const opened = [];
    const context = createController(session, services, {
        host: { openIncludedDocument: async (document, sourceId) => { opened.push(sourceId); return library; } }
    });

    await context.send({ type: "webview-ready" });
    const first = context.last("diagram-document").bindingId;
    await context.send({ type: "include-open", documentVersion: session.version, index: 0, path: "./lib/util.clrs" });

    assert.deepEqual(opened, ["C:/p/lib/util.clrs"]);
    assert.equal(context.controller.document, library);
    assert.equal(context.controller.panel, context.panel);
    assert.deepEqual(context.titles, ["Diagrama - util.clrs"]);
    assert.equal(context.last("diagram-document").fileName, "util.clrs");
    assert.equal(context.last("diagram-document").bindingId, first + 1);
    assert.deepEqual(context.last("diagram-includes").functions.map(item => [item.name, item.file]), [["Doble", null], ["Sumar", null]]);
    assert.equal(context.subscriptions.active, 1, "Deja de seguir el documento anterior.");
});

test("una petición del documento anterior nunca se aplica al nuevo", async () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const session = createSession("C:/p/main.clrs", MAIN);
    // La misma versión y la misma cabecera: solo el enlace los distingue.
    const library = createSession("C:/p/lib/util.clrs", MAIN);
    const context = createController(session, services, { host: { openIncludedDocument: async () => library } });
    const removal = { type: "include-remove", documentVersion: session.version, index: 0, path: "./lib/util.clrs" };

    assert.equal(session.version, library.version);
    await context.send({ type: "webview-ready" });
    await context.send({ type: "include-open", documentVersion: session.version, index: 0, path: "./lib/util.clrs" });
    await context.send(removal);
    await context.send({ type: "document-ready", bindingId: context.controller.bindingId - 1 });
    await context.send(removal);
    assert.equal(context.applied.length, 0);
    assert.equal(library.getSource(), MAIN);

    await context.send({ type: "document-ready", bindingId: context.controller.bindingId });
    await context.send(removal);
    assert.equal(context.applied.length, 1);
});

test("la vista solo puede abrir lo que está escrito en la cabecera", async () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB, "C:/secreto.clrs": "" });
    const session = createSession("C:/p/main.clrs", MAIN.replace("./lib/util.clrs", "./falta.clrs"));
    const opened = [];
    const context = createController(session, services, { host: { openIncludedDocument: async (_, id) => opened.push(id) } });

    await context.send({ type: "webview-ready" });
    await context.send({ type: "include-open", documentVersion: session.version, index: 0, path: "../secreto.clrs" });
    await context.send({ type: "include-open", documentVersion: session.version, index: 0, path: "./falta.clrs" });

    assert.deepEqual(opened, []);
    assert.deepEqual(context.failures.map(error => error.code), ["CLRS_DIAGRAM_EDIT_STALE_DOCUMENT", "CLRS_DIAGRAM_INCLUDE_NOT_ALLOWED"]);
});

test("una biblioteca se quita como cualquier inclusión, pero no tiene archivo que abrir", async () => {
    const source = `incluir "clrs.lib.std"\n${MAIN}`;
    const session = createSession("C:/p/main.clrs", source);
    const context = createController(session, createServices({ "C:/p/lib/util.clrs": LIB }), {
        host: { openIncludedDocument: () => assert.fail("No hay archivo que abrir.") }
    });
    const library = { documentVersion: session.version, index: 0, path: "clrs.lib.std" };

    await context.send({ type: "webview-ready" });
    await context.send({ type: "include-open", ...library });
    assert.match(context.failures[0].message, /«clrs\.lib\.std» es una biblioteca de CLRS/u);
    await context.send({ type: "include-remove", ...library });
    assert.equal(context.applied.length, 1);
    assert.equal(session.getSource(), MAIN);
});

test("un cambio en un archivo incluido actualiza el diagrama del documento", async () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const session = createSession("C:/p/main.clrs", MAIN);
    const context = createController(session, services);

    await context.send({ type: "webview-ready" });
    services.files["C:/p/lib/util.clrs"] = "Triple(x)\n    retornar x * 3";
    services.documentAnalysisService.invalidateSource("C:/p/lib/util.clrs");
    services.documentAnalysisService.invalidateSource("C:/p/otro.clrs");

    const refresh = context.scheduled.filter(entry => entry.delay > 0);

    assert.equal(refresh.length, 1);
    refresh[0].callback();
    await settle();
    assert.deepEqual(context.last("diagram-includes").functions.map(item => item.name), ["Triple", "Propia"]);
    assert.equal(context.last("diagram-model").projection.semanticDiagnostics.length, 1);

    context.controller.dispose();
    assert.deepEqual(services.documentAnalysisService.invalidateSource("C:/p/lib/util.clrs").length, 1);
    assert.equal(context.scheduled.length, 2, "Cerrado, ya no programa actualizaciones.");
});

test("sin CLRS SDK el panel dice qué falta, y se dibuja solo en cuanto lo hay", async () => {
    const problem = Object.assign(new Error("interno"), { code: "CLRS_SDK_NOT_FOUND", publicMessage: "Falta CLRS SDK." });
    const language = new LanguageDiagnosticsService();
    let isMissing = true;
    const documentAnalysisService = createAnalysisService({ languageDiagnosticsService: {
        async analyze(source) { if (isMissing) { throw problem; } return language.analyze(source); }
    } });
    const context = createController(createSession("C:/p/main.clrs", "escribir 1\n"), { ...createServices({}), documentAnalysisService },
        { controller: { developerLogger: { error() {} } } });

    await context.send({ type: "webview-ready" });
    assert.equal(context.last("source-unavailable").error, "Falta CLRS SDK.");
    assert.equal(context.last("diagram-model"), undefined);

    isMissing = false;
    documentAnalysisService.invalidateDocuments();
    context.scheduled.at(-1).callback();
    await settle();
    assert.equal(context.last("diagram-model").projection.status, "ready");
});

// Adaptador de VS Code ----------------------------------------------------------------------

test("en un archivo grande se dibuja al dejar de escribir, no con cada tecla", async () => {
    const services = createServices({});
    const small = "a = 1\n", large = "a = 1\n".repeat(6000);
    const session = createSession("C:/p/main.clrs", small);
    const listeners = [];
    const { scheduled, posted, controller, send, last } = createController(session, services, { host: {
        onDocumentChange(document, listener) { listeners.push(listener); return { dispose() {} }; }
    } });
    const models = () => posted.filter(({ type }) => type === "diagram-model").map(({ documentVersion }) => documentVersion);
    const type = text => {
        session.edit(text);
        listeners.at(-1)();
    };
    const waiting = () => scheduled.filter(({ disposed, done, delay }) => delay === 200 && !disposed && !done);
    const stopWriting = () => { for (const entry of waiting()) { entry.done = true; entry.callback(); } return settle(); };
    type("a = 2\n");
    await settle();
    assert.equal(models().at(-1), session.version, "Un archivo corto se actualiza al momento");
    const before = models().length;
    for (let i = 0; i < 5; i++) { type(large + `b = ${i}\n`); }
    await settle();
    assert.equal(models().length, before);
    assert.equal(waiting().length, 1, "Cada tecla reinicia la espera");
    await stopWriting();
    assert.deepEqual(models().slice(before), [session.version]);
    // Quien pide un archivo de la revisión actual no debe esperar.
    type(large + "c = 1\n");
    assert.notEqual(models().at(-1), session.version);
    await send({ type: "request-export-svg", documentVersion: session.version });
    assert.equal(models().at(-1), session.version);
    assert.equal(last("export-svg").documentVersion, session.version);
    assert.equal(waiting().length, 0);
    // Al cerrar no queda nada por enviar.
    type(large);
    controller.dispose();
    assert.equal(waiting().length, 0);
});

test("un programa que no se puede dibujar o exportar entero dice qué hacer", async () => {
    const services = createServices({});
    async function open(name, text) {
        const host = createController(createSession(`C:/p/${name}.clrs`, text), services);
        await host.send({ type: "webview-ready" });
        return host;
    }
    // Demasiadas figuras para un solo mensaje, y demasiado texto.
    const many = await open("muchas", "a = 1\n".repeat(20_000));
    assert.match(many.last("source-unavailable").error, /demasiadas figuras.*`incluir`.*selecciona una parte/u);
    assert.equal(many.last("diagram-model"), undefined);
    const long = await open("largo", `a = "${"x".repeat(600 * 1024)}"`);
    assert.match(long.last("source-unavailable").error, /demasiado grande para dibujarlo.*`incluir`/u);
    const other = await open("corto", "a = 1");
    for (const [reason, expected] of [["too-large", /demasiado grande.*«Flujo visible»/u], [undefined, /No hay un diagrama renderizado/u]]) {
        await other.controller.exportSvg();
        const { requestId, documentVersion } = other.last("export-svg");
        await other.send({ type: "svg-error", requestId, documentVersion, ...(reason && { reason }) });
        assert.match(other.failures.at(-1).message, expected);
    }
});

test("el explorador empieza en el proyecto, filtra .clrs y el archivo se abre junto al código", async () => {
    const dialogs = [];
    const shown = [];
    const file = path => ({ scheme: "file", fsPath: path, toString: () => `file:///${path}` });
    const editorFor = (path, viewColumn) => ({
        viewColumn,
        selection: { isEmpty: true, active: { line: 0, character: 0 } },
        document: { uri: file(path), languageId: "clrs-es", version: 1, getText: () => "" }
    });
    const main = editorFor("C:/p/main.clrs", 1);
    const vscode = {
        Uri: { file },
        ViewColumn: { One: 1, Beside: -2 },
        workspace: {
            isTrusted: true,
            getWorkspaceFolder: uri => uri.fsPath.startsWith("C:/p") ? { uri: file("C:/p") } : undefined,
            openTextDocument: async uri => ({ uri })
        },
        window: {
            visibleTextEditors: [main],
            showOpenDialog: async options => { dialogs.push(options); return dialogs.length === 1 ? [file("C:/p/lib/util.clrs")] : undefined; },
            showTextDocument: async (document, options) => { shown.push(options); return editorFor(document.uri.fsPath, options.viewColumn); }
        }
    };
    const host = new VSCodeDiagramHost(vscode, () => "", { diagramTitlePrefix: "Diagrama" });
    const session = new DiagramDocumentSession(vscode, main);

    assert.equal(await host.pickIncludeFile(session), "C:/p/lib/util.clrs");
    assert.equal(await host.pickIncludeFile(session), null);
    assert.equal(dialogs[0].defaultUri.fsPath, "C:/p");
    assert.deepEqual(Object.values(dialogs[0].filters), [["clrs"]]);
    assert.equal(dialogs[0].canSelectMany, false);

    const next = await host.openIncludedDocument(session, "C:/p/lib/util.clrs");

    assert.equal(next.fileName, "util.clrs");
    assert.equal(next.isWholeDocument(), true);
    assert.deepEqual(shown, [{ viewColumn: 1, preserveFocus: false, preview: false }]);
    assert.equal(host.panelTitle(next), "Diagrama - util.clrs");
});

// Vista -------------------------------------------------------------------------------------

function createBridge() {
    const sent = [];
    const seen = [];
    const bridge = new WebviewBridge({
        eventTarget: null,
        acquireVsCodeApi: () => ({ postMessage: message => sent.push(message) }),
        logger: { warn() {}, error() {} }
    });

    bridge.connect({
        onDocument: message => seen.push(["document", message.fileName]),
        onDiagramModel: message => seen.push(["model", message.documentVersion]),
        onIncludes: message => seen.push(["includes", message.includes.length])
    });
    sent.length = 0;

    return {
        bridge, sent, seen,
        receive: message => bridge.handleMessage({ data: createVisualizationMessage("diagram", "host_to_webview", message) })
    };
}

const modelMessage = (services, session) => {
    const capture = readProjection(session, services);

    return {
        model: { type: "diagram-model", projection: capture.presentation, sourceOrigin: capture.sourceOrigin,
            documentVersion: session.version, wholeDocument: true, selection: null },
        includes: { type: "diagram-includes", documentVersion: session.version, ...capture.includes }
    };
};

test("la vista acepta un documento con una versión menor solo tras un enlace nuevo", async () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const session = createSession("C:/p/main.clrs", MAIN);
    const { bridge, sent, seen, receive } = createBridge();
    const old = { ...modelMessage(services, session).model, documentVersion: 40 };
    const fresh = modelMessage(services, session);

    assert.equal(bridge.requestIncludeAdd(), false, "Sin documento no hay nada que incluir.");
    await receive({ type: "diagram-document", bindingId: 1, fileName: "main.clrs", trail: [{ step: 0, name: "main.clrs", path: "main.clrs" }] });
    await receive(old);
    assert.equal((await receive(fresh.model)).handled, false);

    await receive({ type: "diagram-document", bindingId: 2, fileName: "util.clrs", trail: [{ step: 0, name: "util.clrs", path: "util.clrs" }] });
    assert.equal(bridge.requestIncludeAdd(), false, "Espera el modelo del documento nuevo.");
    await receive(fresh.model);
    await receive(fresh.includes);
    // Repetir el enlace no reinicia la vista.
    await receive({ type: "diagram-document", bindingId: 2, fileName: "util.clrs", trail: [{ step: 0, name: "util.clrs", path: "util.clrs" }] });
    assert.equal(bridge.requestIncludeOpen({ index: 0, path: "./lib/util.clrs", name: "util.clrs" }), true);
    assert.equal(bridge.requestIncludeRemove({ index: 0, path: "./lib/util.clrs" }), true);

    assert.deepEqual(seen, [["document", "main.clrs"], ["model", 40], ["document", "util.clrs"], ["model", session.version], ["includes", 1]]);
    assert.deepEqual(sent.map(message => [message.type, message.payload.bindingId ?? message.payload.path]), [
        ["document-ready", 1], ["document-ready", 2], ["document-ready", 2],
        ["include-open", "./lib/util.clrs"], ["include-remove", "./lib/util.clrs"]
    ]);
});

test("el almacén actualiza los errores sin rehacer el dibujo y no arrastra el del archivo anterior", () => {
    const services = createServices({ "C:/p/lib/util.clrs": LIB });
    const store = new DiagramModelStore();
    const { model } = modelMessage(services, createSession("C:/p/main.clrs", MAIN));
    const withErrors = { ...model, projection: { ...model.projection, semanticDiagnostics: [{ code: "X", message: "x" }] } };
    const drawn = store.acceptProjection(model).model;

    assert.equal(store.acceptProjection(model), store.getState());
    assert.equal(store.acceptProjection(withErrors).semanticDiagnostics.length, 1);
    assert.equal(store.getState().model, drawn);

    store.startDocument();
    assert.equal(store.getState().model, drawn, "Sin parpadeo mientras llega el nuevo.");

    const broken = { ...model, documentVersion: 0, projection: { status: "error", model: null, errors: [{ code: "E", message: "e" }], semanticDiagnostics: [] } };

    assert.notEqual(store.acceptProjection(broken).model, drawn);
});

test("el protocolo rechaza inclusiones y peticiones mal formadas", () => {
    const request = payload => () => createVisualizationMessage("diagram", "webview_to_host", payload);
    const response = payload => () => createVisualizationMessage("diagram", "host_to_webview", payload);
    const include = { index: 0, path: "./a.clrs", name: "a.clrs", library: false, status: "ok", message: null };
    const base = {
        type: "diagram-includes", documentVersion: 1, editable: true, includes: [include], functions: [], libraries: ["clrs.lib.std"],
        linkable: []
    };
    const method = {
        name: "Nodo.Ver", structure: "Nodo", method: "Ver", parameters: ["n", "A[]"], callLines: [3], keptLines: [], receiver: "nodo",
        obstacles: [{ kind: "taken", line: null }]
    };

    assert.doesNotThrow(response(base));
    assert.doesNotThrow(request({ type: "include-add", documentVersion: 1 }));
    assert.throws(request({ type: "include-add", documentVersion: 1, path: "C:/x.clrs" }));
    assert.throws(request({ type: "include-open", documentVersion: 1, index: -1, path: "./a.clrs" }));
    assert.throws(request({ type: "include-remove", documentVersion: 1, index: 0 }));
    assert.throws(request({ type: "document-ready", bindingId: "1" }));
    assert.throws(response({ ...base, includes: [{ ...include, status: "otro" }] }));
    assert.throws(response({ ...base, includes: [{ ...include, sourceId: "C:/p/a.clrs" }] }));
    assert.throws(response({ ...base, includes: [{ ...include, library: undefined }] }));
    assert.throws(response({ ...base, functions: [{ name: "F", parameters: [1], file: null }] }));
    assert.throws(response({ ...base, libraries: [1] }));
    assert.throws(response({ ...base, libraries: undefined }));
    assert.doesNotThrow(response({ ...base, linkable: [method] }));
    assert.throws(response({ ...base, linkable: undefined }));
    assert.throws(response({ ...base, linkable: [{ ...method, callLines: ["3"] }] }));
    assert.throws(response({ ...base, linkable: [{ ...method, obstacles: [{ kind: "otro", line: 1 }] }] }));
});

// Formulario de llamadas ----------------------------------------------------------------------

const CATALOG = [
    { name: "Doble", parameters: ["x"], file: "lib/util.clrs" },
    { name: "Propia", parameters: [], file: null },
    { name: "Sumar", parameters: ["A[]", "n"], file: "lib/util.clrs" }
];

test("el formulario propone primero las funciones propias y nombra el archivo de las demás", () => {
    assert.deepEqual(getCallSuggestions(CATALOG).map(item => item.label), [
        "Propia()", "Doble(x) — lib/util.clrs", "Sumar(A[], n) — lib/util.clrs"
    ]);
    assert.deepEqual(getCallSuggestions(null), []);
});

test("el formulario avisa si la función no existe o recibe otra cantidad de argumentos", () => {
    const describe = (name, values) => describeCall(CATALOG, name, values);

    assert.deepEqual(describe("Doble", "3"), { kind: "info", message: "Doble(x) — lib/util.clrs" });
    assert.deepEqual(describe("Doble", "3, 4"), { kind: "warning", message: "«Doble(x)» recibe 1 argumento, y aquí hay 2. Sobra el último." });
    assert.deepEqual(describe("Propia", "1"), { kind: "warning", message: "«Propia()» no recibe argumentos, y aquí hay 1." });
    assert.equal(describe("Sumar", "[1, 2], Doble(1, 2)").kind, "info");
    assert.match(describe("Nada", "").message, /No hay una función «Nada»/u);
    assert.equal(describeCall(null, "Nada", ""), null, "Sin catálogo no se puede afirmar nada.");
    assert.equal(describe("", ""), null);

    // Mientras se escribe no se avisa; la firma sí se muestra, para saber qué argumentos espera.
    const writing = (name, values, ...reviewed) => describeCall(CATALOG, name, values, field => reviewed.includes(field));
    assert.equal(writing("Dob", ""), null);
    assert.equal(writing("Dob", "", "identifier").kind, "warning");
    assert.deepEqual(writing("Doble", "", "identifier"), { kind: "info", message: "Doble(x) — lib/util.clrs" });
    assert.equal(writing("Doble", "", "identifier", "arguments").kind, "warning");
});

test("los argumentos se cuentan sin confundir cadenas ni llamadas anidadas", () => {
    for (const [text, expected] of [["", 0], ["  ", 0], ["a", 1], ["a, b", 2], ["F(a, b), [1, 2]", 2], ["\"x, \\\", y\", 1", 2]]) {
        assert.equal(countArguments(text), expected, text);
    }
});
