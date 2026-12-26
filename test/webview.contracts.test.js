import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
    createVisualizationMessage, decodeVisualizationMessage, WebviewDirection, WebviewMode, WebviewProtocolError,
    MAX_DIAGRAM_SVG_UNITS, MAX_REPORT_PDF_UNITS
} from "../src/api/shared/webview.js";
import { createVSCodeWebviewPanel } from "../extension/adapters/VSCodeWebviewPanel.js";
import { DiagramDocumentSession } from "../extension/adapters/DiagramDocumentSession.js";
import { VSCodeDiagramHost } from "../extension/adapters/VSCodeDiagramHost.js";
import { DiagramCommandController } from "../extension/controllers/DiagramCommandController.js";
import { CodeCommandController } from "../extension/controllers/CodeCommandController.js";
import { assertStandaloneDiagramSvg } from "../extension/security/StandaloneDiagramSvg.js";
import { ComplexityReportBridge } from "../frontend/src/report/ComplexityReportBridge.js";
import { isWebviewHostEvent } from "../frontend/src/extension/WebviewHostEvents.js";
import { createReportFormulaRenderer, renderClrsFormula } from "../frontend/src/math/RenderFormula.js";
import { trustedTestCapabilities } from "./support/trusted-workspace.js";

const { DIAGRAM, REPORT } = WebviewMode;
const { REQUEST, RESPONSE } = WebviewDirection;
const position = { startLine: 1, startColumn: 1 };
const svg = extra => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${extra}</svg>`;
const location = (line = 1) => ({ startLine: line, startColumn: 1 });
const encode = (message, mode = DIAGRAM) => createVisualizationMessage(mode, REQUEST, message);
const emit = (message, mode = DIAGRAM) => createVisualizationMessage(mode, RESPONSE, message);
const inert = () => ({ dispose() {} });

test("la versión y dirección de cada vista se comprueban antes de aceptar sus acciones", () => {
    const good = encode({ type: "navigate", location: position, nodeId: "N1", documentVersion: 4 });
    assert.deepEqual(decodeVisualizationMessage(DIAGRAM, REQUEST, JSON.parse(JSON.stringify(good))), {
        type: "navigate", location: position, nodeId: "N1", documentVersion: 4
    });
    for (const [mode, direction, candidate] of [
        [REPORT, REQUEST, good], [DIAGRAM, RESPONSE, good], [DIAGRAM, REQUEST, { ...good, protocolVersion: 2 }],
        [DIAGRAM, REQUEST, { ...good, panelId: "other" }], [DIAGRAM, REQUEST, { ...good, type: "select-function" }],
        [DIAGRAM, REQUEST, { ...good, payload: { ...good.payload, uri: "file:///other.clrs" } }],
        [DIAGRAM, REQUEST, { ...good, payload: { ...good.payload, location: { ...position, endColumn: 0 } } }],
        [DIAGRAM, REQUEST, { ...good, payload: { ...good.payload, documentVersion: "4" } }],
        [DIAGRAM, REQUEST, { ...good, payload: { ...good.payload, extra: { nested: true } } }]
    ]) { assert.throws(() => decodeVisualizationMessage(mode, direction, candidate), WebviewProtocolError); }
    assert.throws(() => encode({ type: "diagram-edit", requestId: "edit-1", expectedDocumentVersion: 4,
        intent: { schemaVersion: 1, operation: "insert-code", identityId: "x", figure: "assignment", values: {} } }), WebviewProtocolError);
});

test("el presupuesto se aplica a textos largos y grafos profundos sin registrar contenido", () => {
    const valid = encode({ type: "svg", requestId: "ticket-1", documentVersion: 1, svg: svg("") });
    assert.throws(() => decodeVisualizationMessage(DIAGRAM, REQUEST, {
        ...valid, payload: { ...valid.payload, svg: "x".repeat(MAX_DIAGRAM_SVG_UNITS + 1025) }
    }), { code: "WEBVIEW_SIZE" });
    const report = { kind: "complexity-report", document: { version: 1 }, functions: [] };
    report.loop = report;
    assert.throws(() => emit({ type: "complexity-report", report, selectedFunctionId: null, documentVersion: 1 }, REPORT), { code: "WEBVIEW_SIZE" });
});

test("el puerto sólo recibe mensajes de su panel vivo y limita volumen incluso si son inválidos", async () => {
    let receive, close, options, now = 0, posted, disposed = 0;
    const panel = createVSCodeWebviewPanel({
        Uri: { joinPath: (...parts) => parts }, ViewColumn: { Beside: 2 }, window: {
            createWebviewPanel(_type, _title, _column, settings) {
                options = settings;
                return { webview: { postMessage: value => { posted = value; return true; }, onDidReceiveMessage(listener) {
                    receive = listener; return { dispose() { disposed += 1; } };
                } }, onDidDispose(listener) { close = listener; return inert(); }, dispose() {}, reveal() {} };
            }
        }
    }, (_webview, _uri, mode) => mode, { context: { extensionUri: "ext" }, viewType: "report", title: "Report", mode: REPORT, clock: () => now });
    const received = [];
    panel.onMessage((message, origin) => { assert.equal(origin, panel); received.push(message); });
    assert.equal(options.enableCommandUris, false);
    assert.deepEqual(options.portMapping, []);
    assert.deepEqual(options.localResourceRoots, [["ext", "frontend", "dist"]]);
    for (let i = 0; i < 240; i += 1) { await receive(encode({ type: "webview-ready" })); }
    await receive(encode({ type: "ready" }, REPORT));
    assert.deepEqual(received, []);
    now = 10_000;
    await receive(encode({ type: "ready" }, REPORT));
    assert.deepEqual(received, [{ type: "ready" }]);
    assert.equal(panel.postMessage({ type: "selection", location: position, documentVersion: 1 }), false);
    assert.equal(panel.postMessage({ type: "report-error", documentVersion: 1, error: { code: "TEST", message: "Error", location: null } }), true);
    assert.equal(posted.protocol, REPORT);
    close();
    await receive(encode({ type: "ready" }, REPORT));
    assert.equal(disposed, 1);
    assert.equal(received.length, 1);
    assert.equal(panel.postMessage({ type: "anything" }), false);
});

test("un panel viejo y una revisión vieja no pueden navegar, ejecutar o guardar; el SVG exige un ticket de un solo uso", async () => {
    const posts = [], calls = [];
    let lastClose;
    const controller = new DiagramCommandController({
        capabilities: trustedTestCapabilities,
        host: {
            createPanel: () => ({ postMessage(message) { posts.push(message); return true; }, onDispose(listener) { lastClose = listener; return inert(); },
                onMessage: inert, dispose() {} }),
            schedule: inert, onDocumentChange: inert, onSelectionChange: inert, getActiveDocument() {},
            revealLocation(doc) { calls.push(["navigate", doc.documentUri]); return true; },
            saveDocument(doc) { calls.push(["save", doc.documentUri]); return true; },
            saveSvg(value) { calls.push(["svg", value]); return true; }
        }, presenter: { present() {}, info() {} }, executionTraceService: { getSnapshot() {}, subscribe: inert },
        executeDocument(doc) { calls.push(["run", doc.documentUri]); }, stopDocument(doc) { calls.push(["stop", doc.documentUri]); },
        initialSourceDelay: 0
    });
    const oldPanel = controller.openDiagram({}, { documentUri: "old.clrs", version: 1 }).value.panel;
    const disposeOld = lastClose;
    const document = { documentUri: "new.clrs", version: 1 };
    const panel = controller.openDiagram({}, document).value.panel;
    disposeOld();
    for (const type of ["navigate", "execute-document", "stop-document", "save-document", "request-export-svg"]) {
        assert.equal((await controller.handlePanelMessage({ type, location: position, documentVersion: 1 }, oldPanel)).value.reason, "stale-panel");
        assert.equal((await controller.handlePanelMessage({ type, location: position, documentVersion: 0 }, panel)).value.reason, "stale-document");
    }
    const reply = (requestId, content = svg("")) => ({ type: "svg", requestId, documentVersion: 1, svg: content });
    await controller.handlePanelMessage(reply("unissued"), panel);
    assert.equal((await controller.exportSvg()).value.requested, true);
    assert.equal((await controller.exportSvg()).value.requested, false);
    const requestId = posts.at(-1).requestId;
    await controller.handlePanelMessage(reply(requestId), oldPanel);
    await controller.handlePanelMessage(reply(requestId + "x"), panel);
    assert.deepEqual(calls, []);
    const unsafe = await controller.handlePanelMessage(reply(requestId, svg("<script/>")), panel);
    assert.equal(unsafe.ok, false);
    assert.deepEqual(calls, []);
    await controller.exportSvg();
    const second = posts.at(-1).requestId;
    await controller.handlePanelMessage(reply(second), panel);
    await controller.handlePanelMessage(reply(second), panel);
    await controller.exportSvg();
    document.version = 2;
    await controller.handlePanelMessage(reply(posts.at(-1).requestId), panel);
    assert.deepEqual(calls, [["svg", svg("")]]);
    controller.dispose();
});

test("se revalida la sesión después del selector nativo de guardado", async () => {
    const dialog = Promise.withResolvers();
    let current = true;
    let writes = 0;
    const host = new VSCodeDiagramHost({ window: { showSaveDialog: () => dialog.promise },
        workspace: { fs: { writeFile() { writes += 1; } } } }, null, { capabilities: trustedTestCapabilities });
    const saving = host.saveSvg(svg(""), { isCurrent: () => current });
    current = false;
    dialog.resolve({ path: "diagram.svg" });
    assert.equal(await saving, false);
    assert.equal(writes, 0);
});

test("Guardar como usa la URI confirmada por VS Code y no el archivo que quedó activo", async () => {
    const initial = { uri: { fsPath: "Untitled-1", toString: () => "untitled:1" }, languageId: "clrs-es", isUntitled: true };
    const uri = { fsPath: "C:/saved/programa.clrs", scheme: "file", toString: () => "file:///saved/programa.clrs" };
    const saved = { uri, isUntitled: false, version: 1, languageId: "clrs-es" };
    const unrelated = { document: { ...saved, uri: { toString: () => "file:///otro.clrs" } } };
    const vscode = { window: { activeTextEditor: unrelated, visibleTextEditors: [unrelated] },
        workspace: { save: requested => { assert.equal(requested, initial.uri); return uri; },
            openTextDocument: requested => { assert.equal(requested, uri); return saved; } } };
    const document = new DiagramDocumentSession(vscode, { document: initial, selection: { isEmpty: true } });
    assert.equal(await document.save(), true);
    assert.equal(document.document, saved);
    assert.equal(document.documentUri, uri.toString());
});

test("una ejecución solicitada por un panel que se cierra mientras guarda nunca se lanza", async () => {
    const saving = Promise.withResolvers();
    let active = true, launches = 0;
    const controller = new CodeCommandController({ capabilities: trustedTestCapabilities, path: { join: (...parts) => parts.join("/") },
        host: { getActiveDocument() {}, getWorkspaceRoot() {}, runCli() { launches += 1; }, stopExecution() {}, writeClipboard() {}, showGeneratedPath() {} },
        presenter: { present() {}, info() {} }, generateJavaScriptUseCase: { execute() {} } });
    const pending = controller.runDocument("extension", { filePath: "programa.clrs", save: () => saving.promise }, { isCurrent: () => active });
    active = false;
    saving.resolve(true);
    assert.deepEqual((await pending).value, { cancelled: true });
    assert.equal(launches, 0);
});

test("el bridge del informe sólo recibe mensajes del padre y nunca rebobina una revisión publicada", () => {
    const parent = {};
    let receive;
    const eventTarget = { parent, addEventListener(_type, listener) { receive = listener; }, removeEventListener() {} };
    const posted = [], reports = [];
    const bridge = new ComplexityReportBridge({ eventTarget, acquireVsCodeApi: () => ({ postMessage: message => posted.push(message) }) });
    const received = [];
    const disconnect = bridge.connect(message => message.report ? reports.push(message.report) : received.push(message));
    const report = version => emit({ type: "complexity-report", documentVersion: version, selectedFunctionId: null,
        report: { kind: "complexity-report", document: { version }, functions: [] } }, REPORT);
    assert.equal(bridge.navigate(location(1)), false);
    receive({ source: {}, isTrusted: true, data: report(9) });
    receive({ source: parent, isTrusted: false, data: report(8) });
    receive({ source: parent, isTrusted: true, data: report(3) });
    receive({ source: parent, isTrusted: true, data: report(2) });
    assert.deepEqual(reports.map(item => item.document.version), [3]);
    assert.equal(bridge.navigate(location(2)), true);
    assert.equal(posted.at(-1).payload.documentVersion, 3);

    const ticket = { requestId: "pdf-1", documentVersion: 3 };
    receive({ source: parent, isTrusted: true, data: emit({ type: "export-pdf", ...ticket, functionId: "TF", source: null,
        product: { name: "CLRS", version: "1.0.0" } }, REPORT) });
    assert.equal(received[0].functionId, "TF");
    assert.equal(bridge.requestPdf("TF"), true, "Pedir un PDF no retira el informe publicado.");
    assert.deepEqual(posted.at(-1).payload, { functionId: "TF", documentVersion: 3 });
    for (const [pdf, type, payload] of [
        ["JVBERg==", "pdf", { ...ticket, pdf: "JVBERg==" }], [null, "pdf-error", ticket],
        ["A".repeat(MAX_REPORT_PDF_UNITS + 1), "pdf-error", ticket]
    ]) {
        assert.equal(bridge.answerPdf(received[0], pdf), true);
        assert.deepEqual([posted.at(-1).type, posted.at(-1).payload], [type, payload]);
    }
    disconnect();
});

test("el bridge distingue al Host aunque VS Code oculte window.parent", () => {
    const outer = {};
    const view = { origin: "https://clrs.vscode-webview.net" };
    view.parent = view;
    const event = { isTrusted: true, source: outer, origin: view.origin };
    assert.equal(isWebviewHostEvent(event, view), true);
    assert.equal(isWebviewHostEvent({ ...event, source: view }, view), false);
    assert.equal(isWebviewHostEvent({ ...event, origin: "https://example.invalid" }, view), false);
    assert.equal(isWebviewHostEvent({ ...event, isTrusted: false }, view), false);
    assert.equal(isWebviewHostEvent({ ...event, source: null }, view), false);
});

test("el SVG autónomo sólo admite lo que escribe el dibujo: geometría, texto, colores y puntas propias", () => {
    const safe = svg('<defs><marker id="arrow" markerWidth="8" markerHeight="8"><path d="M0,0 L8,4"/></marker></defs>' +
        '<path class="edge" d="M0,0 L8,4" fill="none" stroke="#141E28" stroke-width="2" marker-end="url(#arrow)"/>' +
        '<text xml:space="preserve"><tspan>&lt;img&gt; &amp;#60;</tspan></text>');
    assert.doesNotThrow(() => assertStandaloneDiagramSvg(safe));
    for (const invalid of [
        svg('<script>alert(1)</script>'), svg('<g onload="alert(1)"/>'), svg('<foreignObject><div/></foreignObject>'),
        svg('<image href="https://example.invalid/x"/>'), svg('<use href="#local"/>'),
        svg('<path marker-end="url(https://example.invalid/p#id)"/>'), svg('<path marker-end="url(#a) url(https://example.invalid)"/>'),
        svg('<path style="fill:red"/>'), svg("<style>.x{fill:red}</style>"), svg('<path fill="url(https://example.invalid/x)"/>'),
        svg('<path fill="red;stroke:url(//example.invalid)"/>'), svg('<filter id="f"/>'), svg('<g data-x="1"/>'),
        svg('<g xml:base="https://example.invalid/"/>'), svg('<g xmlns="http://www.w3.org/1999/xhtml"/>'),
        `<!DOCTYPE z [<!ENTITY data SYSTEM "file:///secret">]>${svg("&data;")}`, `<?xml-stylesheet href="file:///x"?>${svg("")}`,
        // Un visor XML no abre el archivo si contiene uno de estos caracteres.
        svg("<text>a\u0007b</text>"), svg("<text>&#7;</text>"), svg("<text>\uFFFE</text>"), svg("<text>\uD83D</text>"), svg('<g class="&#x1f;"/>'),
        svg("") + svg(""), svg("<g></text>"), svg("").replace("0 0 10 10", "0 0 0 10")
    ]) { assert.throws(() => assertStandaloneDiagramSvg(invalid), /SVG autónomo/u); }
});

test("el informe reutiliza sólo la misma fórmula, modo y selección dentro de su presupuesto", () => {
    let count = 0;
    const katex = { renderToString(source, options) {
        assert.equal(options.trust, false);
        count++;
        return source === "large" ? "x".repeat(262144) : source;
    } };
    const render = createReportFormulaRenderer();
    for (let i = 0; i < 10; i++) assert.equal(render(katex, "n", true), "n");
    assert.equal(count, 1);
    render(katex, "n", false);
    createReportFormulaRenderer()(katex, "n", true);
    assert.equal(count, 3);
    render(katex, "large", true);
    render(katex, "large", true);
    assert.equal(count, 5);
    assert.equal(render(katex, "x".repeat(8193), true), null);
    assert.equal(count, 5);
});

test("KaTeX conserva fórmulas normales y no habilita enlaces, imágenes ni clases pedidas por la fórmula", () => {
    const requireFrontend = createRequire(new URL("../frontend/package.json", import.meta.url));
    const katex = requireFrontend("katex");
    assert.match(renderClrsFormula(katex, "\\sum_{i=1}^n i", true), /class="katex-display"/u);
    for (const formula of ["\\href{https://example.invalid}{x}", "\\includegraphics{https://example.invalid/x}", "\\htmlClass{injected}{x}"]) {
        assert.doesNotMatch(renderClrsFormula(katex, formula, false), /<(?:a|img)\b|class="injected"/u);
    }
    assert.equal(renderClrsFormula(katex, "x".repeat(8193), false), null);
    assert.match(renderClrsFormula(katex, "\\def\\x{\\x}\\x", false), /katex-error/u);
});
