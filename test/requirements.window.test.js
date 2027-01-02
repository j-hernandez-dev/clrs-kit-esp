import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { VSCodeRequirementsHost } from "../extension/adapters/VSCodeRequirementsHost.js";
import { createWebviewContentSecurityPolicy } from "../extension/commands/webview/WebViewContent.js";
import { RequirementsController } from "../extension/controllers/RequirementsController.js";
import { createWorkspaceCapabilities } from "../extension/security/WorkspaceCapabilities.js";
import { RequirementsBridge } from "../frontend/src/requirements/RequirementsBridge.js";
import { describeContents, ERROR_REASONS } from "../frontend/src/requirements/SpecificationText.js";
import { CODE_LINKS, groupLinks, NO_FILTERS, outcomeOf, splitRequirementIds, titleOf } from "../src/api/shared/requirements.js";
import { MemorySourceResolver } from "./support/MemorySourceResolver.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { createRequirementSpecification } from "../src/requirements/RequirementSpecification.js";
import {
    createVisualizationMessage, decodeVisualizationMessage, WebviewDirection, WebviewMode
} from "../src/webview/VisualizationProtocol.js";
import { programReader } from "./support/ProgramReader.js";

const FILES = {
    "/p/principal.clrs": "/* #proyecto Orden */\n/*\n#id RF-001\n#requisito Ordenar\n#descripcion\n    Texto.\n    - Uno\n" +
        "#estado Nuevo\n#dependencias RNF-001\n#costo Bajo\n*/\nx = 1\n",
    "/p/lib/orden.clrs": "/*\n#id RNF-001\n#requisito Memoria\n#descripcion O(1).\n*/\n" +
        "/* #implementa RF-001 */\nOrdenar(A)\n    retornar A\n/* #verifica RF-001:Aprobada */\nescribir Ordenar([1])\n"
};

function createDocument(path, files = FILES) {
    return {
        fileName: path, isClosed: false, uri: { scheme: "file", fsPath: path, toString: () => `file://${path}` },
        getText: () => files[path]
    };
}

const createService = files => new RequirementProjectService({ readFunctions: source => programReader.readFunctions(source), sourceResolver: new MemorySourceResolver(files) });

async function openReady(window) {
    await window.controller.open({});
    await window.panels[0].send({ type: "ready" });
    return window;
}

async function specify(files = FILES, path = "/p/principal.clrs") {
    const project = await createService(files).load({ sourceCode: files[path], documentName: "x.clrs", sourcePath: path });

    return createRequirementSpecification(project);
}

/** Un controlador con una ventana de prueba. */
function createWindow({ path = "/p/principal.clrs", projectService = createService(FILES), isTrusted = true } = {}) {
    const saved = [];
    const notices = [];
    const posted = [];
    const revealed = [];
    const failures = [];
    const panels = [];
    const timers = [];
    const events = {};
    const host = {
        session: path == null ? null : { document: createDocument(path), viewColumn: 1 },
        getActiveSession() { return this.session; },
        describe: ({ document }) => document == null ? null
            : { sourceCode: document.getText(), documentName: document.fileName.split("/").at(-1), sourcePath: document.fileName },
        findSavedCopy: () => host.saved ?? null,
        onDidMove(getSession, listener) {
            events.move = change => listener(change(getSession()));
            return { dispose: () => { delete events.move; } };
        },
        schedule(callback) {
            const timer = { callback, dispose() { this.callback = null; } };
            timers.push(timer);
            return timer;
        },
        titleOf: name => `Especificación de requisitos - ${name}`,
        createPanel(context, title) {
            const panel = {
                disposed: false, title, reveals: 0,
                postMessage(message) {
                    // Lo que se envía debe cumplir el protocolo.
                    createVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.RESPONSE, message);
                    posted.push(message);
                    return true;
                },
                onMessage(listener) { this.send = message => listener(message); return { dispose: () => { this.send = null; } }; },
                onDispose(listener) { this.close = listener; return { dispose() {} }; },
                setTitle(title) { this.title = title; },
                reveal() { this.reveals += 1; },
                dispose() { this.disposed = true; this.close(); }
            };
            panels.push(panel);
            return panel;
        },
        async revealLocation(session, location) { revealed.push(location); return true; },
        async savePdf(pdf, target) { saved.push({ pdf, ...target }); return true; },
        async saveMarkdown(markdown, target) { saved.push({ markdown, ...target }); return host.savesMarkdown?.() ?? true; }
    };
    const logged = [];
    const controller = new RequirementsController({
        host, projectService,
        presenter: { present: result => failures.push(result), info: message => notices.push(message) },
        capabilities: createWorkspaceCapabilities({ isTrusted }), product: { name: "CLRS Kit Español", version: "9.9.9" },
        changeMonitor: { onDidChange(listener) { events.change = listener; return { dispose: () => { delete events.change; } }; } },
        developerLogger: { error: (...values) => logged.push(values) }
    });

    /** Deja pasar la espera de las actualizaciones pendientes. */
    const elapse = async () => {
        for (const { callback } of timers.splice(0)) {
            callback?.();
        }
        await new Promise(resolve => setTimeout(resolve, 5));
    };

    return { controller, host, posted, revealed, failures, panels, logged, events, elapse, saved, notices };
}

test("la especificación reúne los textos y separa las ubicaciones", async () => {
    const { specification, locations } = await specify();
    const [order, memory] = specification.requirements;

    assert.deepEqual([specification.title, specification.fileCount, specification.isDeclared], ["Orden", 2, true]);
    assert.deepEqual([order.key, order.id, order.type, order.name, order.fileName, order.line], [
        "RF-001", "RF-001", "Funcional", "Ordenar", "principal.clrs", 3
    ]);
    assert.deepEqual(order.description, [{ kind: "paragraph", text: "Texto." }, { kind: "list", items: ["Uno"] }]);
    assert.deepEqual(order.tables[0].rows.map(({ label, attribute }) => [label, attribute]), [
        ["estado", "Estado"], ["dependencias", "Dependencias"]
    ]);
    assert.deepEqual(order.links.map(({ relation, name, result, fileName, line }) => [relation, name, result, fileName, line]), [
        ["implementa", "Ordenar", null, "lib/orden.clrs", 7],
        ["verifica", "escribir Ordenar([1])", "Aprobada", "lib/orden.clrs", 10]
    ]);
    assert.deepEqual([memory.type, memory.links], ["No funcional", []]);
    assert.deepEqual(specification.warnings.map(({ fileName, line }) => [fileName, line]), [["principal.clrs", 10]]);

    // Cada destino es una posición de la lista; la ruta no sale de la extensión.
    assert.equal(locations[order.links[0].target].sourceId, "/p/lib/orden.clrs");
    assert.equal(locations[order.target].startLine, 3);
    assert.doesNotMatch(JSON.stringify(specification), /\/p\//u);
});

test("los identificadores repetidos o ausentes tienen fichas distintas", async () => {
    const body = id => `/*\n${id}#requisito Uno\n#descripcion Dos.\n*/\n`;
    const { specification } = await specify({ "/p/principal.clrs": body("#id RF-001\n") + body("#id RF-001\n") + body("") + body("") });

    assert.deepEqual(specification.requirements.map(({ key, id }) => [key, id]), [
        ["RF-001", "RF-001"], ["RF-001#2", "RF-001"], ["", null], ["#2", null]
    ]);
});

test("abrir la ventana publica el proyecto cuando la vista está lista", async () => {
    const { controller, posted, panels } = createWindow();
    const result = await controller.open({});

    assert.deepEqual([result.ok, result.value.reused, posted.length], [true, false, 0]);
    assert.equal(panels[0].title, "Especificación de requisitos - principal.clrs", "Desde el principio, mientras carga.");
    await panels[0].send({ type: "ready" });
    assert.deepEqual([posted[0].type, posted[0].revision, posted[0].specification.requirements.length], ["requirements", 1, 2]);

    // Volver a pedirla usa la misma ventana; sin cambios no se publica de nuevo.
    assert.equal((await controller.open({})).value.reused, true);
    assert.deepEqual([panels.length, panels[0].reveals, posted.length], [1, 1, 1]);

    // Una vista que se vuelve a cargar recibe todo otra vez.
    await panels[0].send({ type: "ready" });
    assert.deepEqual([posted.length, posted[1].revision], [2, 2]);
});

test("un destino abre su ubicación y uno de otra publicación no hace nada", async () => {
    const { controller, posted, panels, revealed } = createWindow();
    await controller.open({});
    await panels[0].send({ type: "ready" });
    const [{ specification, revision }] = posted;
    const [link] = specification.requirements[0].links;

    await panels[0].send({ type: "open-target", target: link.target, revision });
    assert.deepEqual([revealed[0].sourceId, revealed[0].startLine], ["/p/lib/orden.clrs", 7]);

    await panels[0].send({ type: "open-target", target: 9999, revision });
    await panels[0].send({ type: "open-target", target: link.target, revision: revision + 1 });
    assert.equal(revealed.length, 1);
});

test("sin un documento CLRS se avisa; con la ventana abierta se conserva el suyo", async () => {
    const empty = createWindow({ path: null });
    assert.equal((await empty.controller.open({})).ok, false);
    assert.deepEqual([empty.failures.length, empty.panels.length], [1, 0]);

    const { controller, host, posted, panels } = createWindow();
    await controller.open({});
    await panels[0].send({ type: "ready" });
    host.session = null;
    assert.equal((await controller.open({})).ok, true);
    assert.equal(posted.at(-1).specification.title, "Orden");
});

test("un fallo al cargar se muestra en la ventana y cerrar la libera", async () => {
    const { controller, host, posted, panels, logged } = createWindow({
        projectService: { load: () => Promise.reject(new Error("disco")) }
    });
    await controller.open({});
    await panels[0].send({ type: "ready" });
    assert.deepEqual([posted, logged.length], [[{ type: "requirements-error", reason: "unreadable", revision: 1 }], 1]);

    panels[0].close();
    assert.equal(await controller.refresh(), false);
    host.session = { document: createDocument("/p/principal.clrs"), viewColumn: 1 };
    await controller.open({});
    assert.equal(panels.length, 2);
    controller.dispose();
    assert.equal(panels[1].disposed, true);
});

test("una carga lenta no publica después de otra ni tras cerrar", async () => {
    const pending = [];
    const projects = createService(FILES);
    const { controller, posted, panels } = createWindow({
        projectService: { load: document => new Promise(resolve => pending.push(() => resolve(projects.load(document)))) }
    });
    await controller.open({});
    const ready = panels[0].send({ type: "ready" });
    const second = controller.refresh();
    pending[1]();
    await second;
    pending[0]();
    await ready;
    assert.equal(posted.length, 1);

    const late = controller.refresh();
    panels[0].close();
    pending[2]();
    assert.equal(await late, false);
    assert.equal(posted.length, 1);
});

test("la ventana sigue los cambios del proyecto y sólo publica si algo cambió", async () => {
    const files = { ...FILES };
    const window = await openReady(createWindow({
        projectService: { load: document => createService(files).load({ ...document, sourceCode: files["/p/principal.clrs"] }) }
    }));
    const { posted, events, elapse } = window;

    // Varios cambios seguidos son una sola actualización.
    files["/p/principal.clrs"] = files["/p/principal.clrs"].replace("Ordenar", "Ordenar todo");
    events.change();
    events.change();
    await elapse();
    assert.deepEqual([posted.length, posted[1].specification.requirements[0].name], [2, "Ordenar todo"]);

    // Escribir en otra parte no cambia la ficha y la vista no se entera.
    files["/p/principal.clrs"] += "y = 2\n";
    events.change();
    await elapse();
    assert.equal(posted.length, 2);

    window.panels[0].close();
    assert.deepEqual(events, {});
});

test("mover el archivo, guardarlo por primera vez o cerrarlo no pierde la ventana", async () => {
    const window = await openReady(createWindow());
    const { host, posted, events, elapse } = window;
    const loaded = [];
    const load = window.controller.projectService.load.bind(window.controller.projectService);
    window.controller.projectService = { load: document => { loaded.push(document.sourcePath); return load(document); } };

    events.move(session => ({ ...session, document: createDocument("/p/lib/orden.clrs") }));
    await elapse();
    assert.deepEqual(loaded, ["/p/lib/orden.clrs"]);

    // Cerrado sin guardar: se explica, y se recupera si aparece guardado.
    events.move(session => ({ ...session, document: null }));
    await elapse();
    assert.deepEqual(posted.at(-1), { type: "requirements-error", reason: "closed", revision: 2 });
    host.saved = { document: createDocument("/p/principal.clrs"), viewColumn: 1 };
    events.change();
    await elapse();
    assert.equal(posted.at(-1).type, "requirements");
});

/** VS Code con esos documentos abiertos y el primero activo. */
function createVSCode(documents) {
    const shown = [];
    const uriOf = fsPath => ({ scheme: "file", fsPath, toString: () => `file://${fsPath}` });
    const vscode = {
        Range: class { constructor(...values) { this.values = values; this.start = { line: values[0], character: values[1] }; } },
        Selection: class { constructor(start) { this.start = start; } },
        TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
        Uri: { file: uriOf },
        workspace: {
            textDocuments: documents,
            onDidRenameFiles(listener) { vscode.rename = files => listener({ files }); return { dispose() {} }; },
            openTextDocument: async uri => documents.find(document => String(document.uri) === String(uri)) ??
                { uri, lineCount: 20, lineAt: () => ({ text: "x".repeat(40) }) }
        },
        window: {
            visibleTextEditors: [],
            async showTextDocument(document, options) {
                const editor = { document, options, revealRange(range) { this.range = range; } };
                shown.push(editor);
                return editor;
            }
        }
    };
    const host = new VSCodeRequirementsHost({
        vscodeApi: vscode, viewType: "x", titlePrefix: "Requisitos", capabilities: { require() {} },
        documentResolver: { getEditor: () => documents.length === 0 ? null : { document: documents[0], viewColumn: 1 } }
    });

    return { vscode, host, shown, uriOf };
}

test("«Ir» abre el archivo junto a la ventana y selecciona la línea", async () => {
    const document = { ...createDocument("/p/lib/orden.clrs"), lineCount: 20, lineAt: () => ({ text: "x".repeat(40) }) };
    const { vscode, host, shown, uriOf } = createVSCode([document]);
    const session = { uri: uriOf("/p/principal.clrs"), viewColumn: 1 };
    vscode.window.visibleTextEditors = [{ document, viewColumn: 3 }];

    await host.revealLocation(session, { sourceId: "/p/lib/orden.clrs", startLine: 7, startColumn: 1, endLine: 7, endColumn: 10 });
    await host.revealLocation(session, { startLine: 2, startColumn: 1 });
    // Uno que ya se ve se muestra donde está; los demás, junto al documento.
    assert.deepEqual(shown.map(({ document: target, options, selection }) =>
        [target.uri.fsPath, options.viewColumn, selection.start.line]), [
        ["/p/lib/orden.clrs", 3, 6], ["/p/principal.clrs", 1, 1]
    ]);
});

test("la sesión sigue a su documento abierto, cerrado, guardado o movido", () => {
    const documents = [createDocument("/p/principal.clrs")];
    const { vscode, host, uriOf } = createVSCode(documents);
    const session = host.getActiveSession();

    assert.equal(host.describe(session).sourceCode, FILES["/p/principal.clrs"]);
    documents.length = 0;
    const closed = host.describe(session);
    assert.deepEqual([closed.sourceCode, closed.documentName, closed.sourcePath], [null, "principal.clrs", "/p/principal.clrs"]);

    // Uno sin guardar que se cierra sólo continúa en otro con el mismo texto.
    const untitled = { uri: { scheme: "untitled", toString: () => "untitled:1" }, viewColumn: 1, text: "x = 1" };
    assert.equal(host.describe(untitled), null);
    assert.equal(host.findSavedCopy(untitled), null);
    documents.push({ ...createDocument("/p/nuevo.clrs"), getText: () => "x = 2" });
    assert.equal(host.findSavedCopy(untitled), null);
    documents[0].getText = () => "x = 1";
    assert.equal(host.findSavedCopy(untitled).uri.fsPath, "/p/nuevo.clrs");

    // Se mueve el archivo o una carpeta que lo contiene; otras, no.
    const moves = [];
    host.onDidMove(() => session, ({ uri }) => moves.push(uri.fsPath.replaceAll("\\", "/")));
    vscode.rename([{ oldUri: uriOf("/p/principal.clrs"), newUri: uriOf("/p/inicio.clrs") }]);
    vscode.rename([{ oldUri: uriOf("/p"), newUri: uriOf("/q") }]);
    vscode.rename([{ oldUri: uriOf("/p/lib"), newUri: uriOf("/p/libreria") }]);
    assert.deepEqual(moves, ["/p/inicio.clrs", "/q/principal.clrs"]);
});

test("el protocolo rechaza datos incompletos y destinos que no son números", async () => {
    const { specification } = await specify();
    const response = payload => createVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.RESPONSE, payload);
    const request = payload => createVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.REQUEST, payload);

    assert.doesNotThrow(() => response({ type: "requirements", project: 1, revision: 1, specification }));
    for (const change of [
        { requirements: [{ ...specification.requirements[0], target: "C:/x.clrs" }] },
        { requirements: [{ ...specification.requirements[0], sourceId: "/p/a.clrs" }] },
        { requirements: [{ ...specification.requirements[0], links: [{ ...specification.requirements[0].links[0], result: 1 }] }] },
        { warnings: [{ message: "x" }] }, { title: null }, { extra: 1 }
    ]) {
        assert.throws(() => response({ type: "requirements", project: 1, revision: 1, specification: { ...specification, ...change } }));
    }

    assert.throws(() => response({ type: "requirements", revision: 1, specification }));
    assert.doesNotThrow(() => request({ type: "request-export-pdf", revision: 1, filters: NO_FILTERS }));
    for (const filters of [undefined, {}, { ...NO_FILTERS, state: "Nuevo" }, { ...NO_FILTERS, file: [1] }, { ...NO_FILTERS, otro: [] }]) {
        assert.throws(() => request({ type: "request-export-markdown", revision: 1, filters }));
    }

    assert.doesNotThrow(() => request({ type: "open-target", target: 0, revision: 1 }));
    assert.throws(() => request({ type: "open-target", target: "/p/a.clrs", revision: 1 }));
    assert.throws(() => request({ type: "navigate", target: 0, revision: 1 }));
    assert.doesNotThrow(() => response({ type: "requirements-error", reason: "closed", revision: 1 }));
    assert.throws(() => response({ type: "requirements-error", reason: "otra", revision: 1 }));
    // Los mensajes de una vista no sirven en otra.
    assert.throws(() => decodeVisualizationMessage(WebviewMode.REPORT, WebviewDirection.REQUEST, request({ type: "ready" })));
});

test("la vista pide abrir destinos de su última publicación y descarta las atrasadas", async () => {
    const { specification } = await specify();
    const target = new EventTarget();
    const sent = [];
    const received = [];
    const bridge = new RequirementsBridge({ eventTarget: target, acquireVsCodeApi: () => ({ postMessage: message => sent.push(message) }) });
    const publish = revision => {
        const event = new Event("message");
        Object.defineProperties(event, {
            data: { value: createVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.RESPONSE, { type: "requirements", project: 1, revision, specification }) },
            isTrusted: { value: true }
        });
        target.dispatchEvent(event);
    };

    const disconnect = bridge.connect(message => received.push(message.revision));
    assert.equal(sent[0].type, "ready");
    assert.equal(bridge.openTarget(3), true);
    assert.deepEqual([sent[1].type, sent[1].payload], ["open-target", { target: 3, revision: 0 }]);
    publish(2);
    publish(1);
    bridge.openTarget(3);
    assert.equal(sent.at(-1).payload.revision, 2);
    disconnect();
    publish(3);
    assert.deepEqual(received, [2]);
    assert.equal(new RequirementsBridge({ eventTarget: target, acquireVsCodeApi: undefined }).openTarget(1), false);
});

test("la vista contesta la petición de PDF de lo que está mostrando", async () => {
    const { specification } = await specify();
    const target = new EventTarget();
    const sent = [];
    const received = [];
    const bridge = new RequirementsBridge({ eventTarget: target, acquireVsCodeApi: () => ({ postMessage: message => sent.push(message) }) });
    const publish = message => {
        const event = new Event("message");
        Object.defineProperties(event, {
            data: { value: createVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.RESPONSE, message) },
            isTrusted: { value: true }
        });
        target.dispatchEvent(event);
    };
    const filters = { ...NO_FILTERS, priority: ["Alta"] };
    const request = { type: "export-pdf", requestId: "a", revision: 3, product: { name: "CLRS", version: "1" }, filters };

    bridge.connect(message => received.push(message.type));
    publish({ type: "requirements", project: 1, revision: 3, specification });
    bridge.requestPdf(filters);
    assert.deepEqual([sent.at(-1).type, sent.at(-1).payload], ["request-export-pdf", { revision: 3, filters }]);
    bridge.requestMarkdown(filters);
    assert.deepEqual([sent.at(-1).type, sent.at(-1).payload], ["request-export-markdown", { revision: 3, filters }]);
    publish(request);
    publish({ ...request, revision: 2 });
    assert.deepEqual(received, ["requirements", "export-pdf"]);

    bridge.answerPdf(request, "JVBERg==");
    assert.deepEqual([sent.at(-1).type, sent.at(-1).payload], ["pdf", { requestId: "a", revision: 3, pdf: "JVBERg==" }]);
    // Sin archivo, o con uno que no cabe en un mensaje, se informa el fallo.
    for (const pdf of [null, "A".repeat(17 * 1024 * 1024)]) {
        bridge.answerPdf(request, pdf);
        assert.deepEqual([sent.at(-1).type, sent.at(-1).payload], ["pdf-error", { requestId: "a", revision: 3 }]);
    }
});

test("el PDF se pide, se comprueba y se guarda en la carpeta del proyecto", async () => {
    const window = await openReady(createWindow());
    const { panels: [panel], posted, saved, notices, events, elapse } = window;
    const pdf = Buffer.from("%PDF-1.7\nx\n%%EOF\n").toString("base64");

    await panel.send({ type: "request-export-pdf", revision: 9, filters: NO_FILTERS });
    assert.equal(posted.length, 1, "Una petición sobre otra publicación no hace nada.");
    await panel.send({ type: "request-export-pdf", revision: 1, filters: NO_FILTERS });
    const request = posted.at(-1);
    assert.deepEqual([request.type, request.revision, request.product], ["export-pdf", 1, { name: "CLRS Kit Español", version: "9.9.9" }]);

    // Editar mientras se genera no invalida lo que se pidió.
    window.controller.projectService = { load: () => createService({ ...FILES, "/p/z.clrs": "/* #id RF-9 */" }).load({
        sourceCode: null, documentName: "x", sourcePath: "/p/principal.clrs"
    }) };
    events.change();
    await elapse();
    assert.equal(posted.at(-1).revision, 2);
    await panel.send({ type: "pdf", requestId: request.requestId, revision: 1, pdf });
    assert.deepEqual([saved.length, saved[0].title, saved[0].root, saved[0].session.document.fileName], [1, "Orden", "/p/", "/p/principal.clrs"]);
    assert.deepEqual(notices, ["Especificación exportada correctamente."]);
});

test("el Markdown lo escribe la extensión con lo que muestra la ventana", async () => {
    const window = await openReady(createWindow());
    const { host, panels: [panel], posted, saved, notices, failures } = window;
    const request = () => panel.send({ type: "request-export-markdown", revision: 1, filters: NO_FILTERS });

    await panel.send({ type: "request-export-markdown", revision: 7, filters: NO_FILTERS });
    assert.equal(saved.length, 0);

    // Mientras el diálogo está abierto no se abre otro.
    let close;
    host.savesMarkdown = () => new Promise(resolve => { close = resolve; });
    const first = request();
    assert.equal((await request()).value.ignored, true);
    close(false);
    assert.equal((await first).value.saved, false);
    assert.deepEqual(notices, []);

    host.savesMarkdown = undefined;
    await request();
    assert.match(saved[1].markdown, /^# Orden\n\n## RF-001 · Ordenar\n/u);
    assert.deepEqual([saved[1].title, saved[1].root, saved[1].isCurrent()], ["Orden", "/p/", true]);
    assert.deepEqual([notices, posted.length], [["Especificación exportada correctamente."], 1]);

    host.savesMarkdown = () => { throw new Error("disco lleno"); };
    assert.equal((await request()).ok, false);
    assert.equal(failures.length, 1);
    host.savesMarkdown = undefined;
    assert.equal((await request()).value.saved, true, "Un fallo no deja bloqueada la exportación.");
});

test("los filtros llegan a los dos archivos, que se distinguen por su nombre", async () => {
    const { panels: [panel], posted, saved } = await openReady(createWindow());
    const filters = { ...NO_FILTERS, type: ["No funcional"] };
    const pdf = Buffer.from("%PDF-1.7\nx\n%%EOF\n").toString("base64");

    await panel.send({ type: "request-export-markdown", revision: 1, filters });
    assert.match(saved[0].markdown, /^# Orden\n\nSelección: 1 de 2 requisitos\. Filtros: tipo «No funcional»\.\n\n## RNF-001 · Memoria\n/u);
    assert.doesNotMatch(saved[0].markdown, /## RF-001/u);
    await panel.send({ type: "request-export-pdf", revision: 1, filters });
    const request = posted.at(-1);
    assert.deepEqual([request.type, request.filters], ["export-pdf", filters]);
    await panel.send({ type: "pdf", requestId: request.requestId, revision: 1, pdf });

    // Con filtros que no quitan nada, el archivo está completo.
    await panel.send({ type: "request-export-markdown", revision: 1, filters: { ...NO_FILTERS, type: ["Funcional", "No funcional"] } });
    assert.deepEqual(saved.map(({ isFiltered }) => isFiltered), [true, true, false]);
    assert.doesNotMatch(saved[2].markdown, /Selección/u);

    // Sin resultados no hay nada que exportar.
    const none = { ...NO_FILTERS, text: "nada" };
    await panel.send({ type: "request-export-markdown", revision: 1, filters: none });
    await panel.send({ type: "request-export-pdf", revision: 1, filters: none });
    assert.deepEqual([saved.length, posted.at(-1)], [3, request]);
});

test("cada proyecto tiene su número, y el mismo desde cualquiera de sus archivos", async () => {
    const files = { ...FILES, "/q/otro.clrs": "/* #proyecto Orden */\n" };
    const { controller, host, posted, panels } = await openReady(createWindow({ projectService: createService(files) }));
    const openFrom = async path => {
        host.session = { document: createDocument(path, files), viewColumn: 1 };
        await controller.open({});
        return posted.at(-1).project;
    };

    assert.equal(posted[0].project, 1);
    assert.equal(await openFrom("/p/lib/orden.clrs"), 1);
    assert.equal(panels[0].title, "Especificación de requisitos - orden.clrs", "Sigue al archivo aunque el contenido sea el mismo.");
    assert.equal(await openFrom("/q/otro.clrs"), 2, "Aunque tenga el mismo título.");
    assert.equal(posted.length, 2);
});

test("sin requisitos, con un conflicto o sin confianza no se exporta", async () => {
    for (const files of [{ "/p/principal.clrs": "x = 1\n" }, { "/p/principal.clrs": "/* #proyecto A */\n/* #proyecto B */\n" }]) {
        const { panels: [panel], posted, saved } = await openReady(createWindow({ projectService: {
            load: () => createService(files).load({ sourceCode: null, documentName: "x", sourcePath: "/p/principal.clrs" })
        } }));
        await panel.send({ type: "request-export-pdf", revision: 1, filters: NO_FILTERS });
        await panel.send({ type: "request-export-markdown", revision: 1, filters: NO_FILTERS });
        assert.deepEqual([posted.length, saved.length], [1, 0]);
    }

    const { panels: [panel], posted, saved, failures } = await openReady(createWindow({ isTrusted: false }));
    await panel.send({ type: "request-export-pdf", revision: 1, filters: NO_FILTERS });
    await panel.send({ type: "request-export-markdown", revision: 1, filters: NO_FILTERS });
    assert.deepEqual([posted.length, saved.length], [1, 0]);
    assert.deepEqual(failures.map(({ errors }) => errors[0].code), Array(2).fill("CLRS_WORKSPACE_TRUST_REQUIRED"));
});

test("el archivo propuesto lleva el título del proyecto, sin lo que un nombre no admite", async () => {
    const { vscode, host, uriOf } = createVSCode([]);
    const proposed = [];
    vscode.Uri.joinPath = (base, ...parts) => [base.fsPath ?? base, ...parts].join("|");
    vscode.window.showSaveDialog = async ({ defaultUri }) => { proposed.push(defaultUri); };
    const save = (title, root, isFiltered = false) =>
        host.savePdf(Buffer.from(""), { session: { uri: uriOf("/p/lib/a.clrs") }, title, root, isFiltered });

    await save("Orden: ¿de menor a mayor?/2", "/p/");
    await save("orden.clrs", null);
    await save("...", "/p/");
    await save("x".repeat(200), "/p/");
    await save("Orden", "/p/", true);
    await host.saveMarkdown("# á", { session: { uri: uriOf("/p/a.clrs") }, title: "Orden", root: "/p/" });
    assert.deepEqual(proposed, [
        "/p/|Orden ¿de menor a mayor 2-requisitos.pdf", "/p/lib/a.clrs|..|orden-requisitos.pdf",
        "/p/|proyecto-requisitos.pdf", `/p/|${"x".repeat(80)}-requisitos.pdf`,
        "/p/|Orden-requisitos-filtrados.pdf", "/p/|Orden-requisitos.md"
    ]);
});

test("los textos concuerdan en número", () => {
    const of = (types, fileCount) => describeContents({ requirements: types.map(type => ({ type })), fileCount });

    assert.equal(of(["Funcional", "Funcional", "No funcional"], 2), "3 requisitos en 2 archivos: 2 funcionales y 1 no funcional");
    assert.equal(of(["No funcional"], 1), "1 requisito en 1 archivo: 1 no funcional");
    assert.equal(of([], 1), "0 requisitos en 1 archivo");
    assert.equal(of([null], 1), "1 requisito en 1 archivo");
    assert.equal(titleOf({ id: null, name: null }), "Sin identificador · Sin nombre");
    // Sólo los resultados sugeridos llevan color.
    assert.deepEqual(["Aprobada", "FALLIDA", "Correcto"].map(outcomeOf), ["passed", "failed", null]);
    assert.deepEqual(splitRequirementIds("RF-001 y RF-002, no RF-0011", new Set(["RF-001"])), [
        { text: "RF-001", isId: true }, { text: " y ", isId: false }, { text: "RF-002", isId: false }, { text: ", no RF-0011", isId: false }
    ]);
    assert.deepEqual(Object.keys(ERROR_REASONS), ["closed", "unreadable"]);
    assert.deepEqual(CODE_LINKS.relations.map(({ relation }) => relation), ["implementa", "verifica"]);
    assert.deepEqual(groupLinks([{ relation: "verifica" }]), [{ attribute: "Verificación", links: [{ relation: "verifica" }] }]);
});

test("la ventana sigue el tema y no admite estilos en atributos", () => {
    const policy = createWebviewContentSecurityPolicy({ cspSource: "https://x.test" }, { mode: WebviewMode.REQUIREMENTS });
    assert.match(policy, /style-src-attr 'none'/u);

    for (const file of ["document-view.css", "requirements/requirements.css"]) {
        const css = readFileSync(new URL(`../frontend/src/${file}`, import.meta.url), "utf8").replace(/\/\*[^]*?\*\//gu, "");
        // Un color sólo aparece como respaldo de una variable del tema.
        const fixed = css.split("\n").filter(line => /#[0-9a-f]{3,8}\b|rgba?\(/iu.test(line) && !/var\(|^\s+rgba/u.test(line));
        assert.deepEqual(fixed, [], file);
    }

    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const command = manifest.contributes.commands.find(({ command: name }) => name === "CLRS.showRequirements");
    assert.deepEqual([command.title, command.icon], ["Especificar requisitos", "$(checklist)"]);
});
