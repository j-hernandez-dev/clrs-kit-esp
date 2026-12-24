import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDefaultDiagram } from "../src/api/shared/visualization.js";
import { createDiagramModelPacket } from "../src/diagram/model/DiagramModelPacket.js";
import { createVisualizationMessage } from "../src/api/shared/webview.js";
import { createWebviewApplication } from "../frontend/src/composition/createWebviewApplication.js";
import { createDiagramRenderSession } from "../frontend/src/renderer/DiagramRenderJob.js";
import { indexMermaidElements } from "../frontend/src/renderer/MermaidElements.js";
import { highlightDiagramSearch } from "../frontend/src/interaction/DiagramDomInteraction.js";

const model = createDefaultDiagram();
const options = { model, bindingId: 3, documentVersion: 7, container: {}, themeConfig: {} };
const ticket = { expectedDocumentVersion: 7, bindingId: 3 };

function fakeView(label, exportSvg = () => `<svg>${label}</svg>`) {
    const node = { classList: new Set() };
    return {
        svgElement: {},
        viewport: {
            getSnapshot() {}, subscribe() {}, panToPoint() {}, setLeftInset() {},
            fitAll() {}, centerNode() {}, focusNode() {}
        },
        releases: 0,
        findNode: id => id === "N1" ? node : null,
        findEdge: () => null,
        exportSvg,
        dispose() { this.releases++; }
    };
}

test("la vista puede usar otro motor sin generar DSL ni deducir IDs desde el DOM", async () => {
    const view = fakeView("otro");
    const application = createWebviewApplication({ renderer: {
        render(request) {
            assert.equal(Object.hasOwn(request, "model"), false);
            assert.deepEqual(request.scene.groups[0].nodes.map(node => node.id), ["N1", "N2"]);
            assert.equal(request.scene.groups[0].edges[0].id, "E1");
            assert.equal(request.container, options.container);
            assert.equal(request.themeConfig, options.themeConfig);
            assert.equal(request.scene.direction, model.direction);
            assert.equal(Object.hasOwn(request, "diagram"), false);
            return view;
        }
    } });
    const job = application.rendering.start(options);
    assert.equal(await job.ready, view);
    highlightDiagramSearch({ view, matches: [{ id: "N1" }], activeNodeId: "N1" });
    assert.ok(view.findNode("N1").classList.has("clrs-diagram-search-active"));
    assert.equal(await application.rendering.exportSvg(ticket), "<svg>otro</svg>");
    application.dispose();
    application.dispose();
    job.dispose();
    assert.equal(view.releases, 1);
    assert.throws(() => application.rendering.start(options), /cerrada/u);
});

test("la última petición gana incluso si dos alcances usan la misma versión", async () => {
    const pending = Promise.withResolvers();
    const first = fakeView("completo"), last = fakeView("aislado");
    const requests = [];
    const session = createDiagramRenderSession({
        render(request) {
            requests.push(request);
            return requests.length === 1 ? pending.promise : last;
        }
    });
    const previous = session.start({ ...options, onRendered: () => assert.fail("vista caducada") });
    const next = session.start({ ...options, model: createDefaultDiagram() });
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(await next.ready, last);
    pending.resolve(first);
    assert.equal(await previous.ready, null);
    assert.equal(first.releases, 1);
    assert.equal(last.releases, 0);
    assert.equal(await session.exportSvg(ticket), "<svg>aislado</svg>");
    session.dispose();
    assert.equal(last.releases, 1);
});

test("los paneles no comparten capturas; se exige origen, revisión y montaje correctos", async () => {
    const a = createDiagramRenderSession({ render: () => fakeView("a") });
    const b = createDiagramRenderSession({ render: () => fakeView("b") });
    await a.start(options).ready;
    await b.start(options).ready;
    assert.equal(await a.exportSvg(ticket), "<svg>a</svg>");
    assert.equal(await b.exportSvg(ticket), "<svg>b</svg>");
    await assert.rejects(a.exportSvg({ ...ticket, bindingId: 4 }));
    await assert.rejects(a.exportSvg({ ...ticket, expectedDocumentVersion: 8 }));
    const pending = a.start(options);
    await assert.rejects(a.exportSvg(ticket));
    await pending.ready;
    await a.start({ ...options, documentVersion: undefined }).ready;
    await assert.rejects(a.exportSvg(ticket));
    a.dispose();
    await assert.rejects(a.exportSvg(ticket));
    assert.equal(await b.exportSvg(ticket), "<svg>b</svg>");
    b.dispose();
});

test("al cambiar de vista durante una exportación no se entrega la captura antigua", async () => {
    const pending = Promise.withResolvers();
    const session = createDiagramRenderSession({ render: () => fakeView("a", () => pending.promise) });
    await session.start(options).ready;
    const result = session.exportSvg(ticket);
    await session.start(options).ready;
    pending.resolve("<svg>anterior</svg>");
    await assert.rejects(result, /cambió/u);
    session.dispose();
});

test("un fallo invalida la captura anterior, libera resultados parciales y admite reintento", async () => {
    const first = fakeView("antes"), second = fakeView("inválida");
    const views = [first, { ...second, findNode: null }, fakeView("después")];
    const session = createDiagramRenderSession({ render: () => views.shift() });
    await session.start(options).ready;
    const invalid = views[0];
    await assert.rejects(session.start(options).ready);
    assert.equal(first.releases, 1);
    assert.equal(invalid.releases, 1);
    await assert.rejects(session.exportSvg(ticket));
    await session.start(options).ready;
    assert.equal(await session.exportSvg(ticket), "<svg>después</svg>");
    session.dispose();
});

test("un visor incompleto o un rechazo del motor no deja una captura válida", async () => {
    const broken = fakeView("rota");
    delete broken.viewport.focusNode;
    const session = createDiagramRenderSession({
        render({ documentVersion }) {
            if (documentVersion === 7) { return broken; }
            throw new Error("Error del motor");
        }
    });
    await assert.rejects(session.start(options).ready);
    assert.equal(broken.releases, 1);
    await assert.rejects(session.start({ ...options, documentVersion: 8 }).ready, /Error del motor/u);
    await assert.rejects(session.exportSvg({ ...ticket, expectedDocumentVersion: 8 }));
    session.dispose();
});

test("el puente rechaza una exportación si cambia el archivo sin cambiar de revisión", async () => {
    const pending = Promise.withResolvers();
    const sent = [];
    const application = createWebviewApplication({
        renderer: { render: () => fakeView("primero", () => pending.promise) },
        bridgeOptions: {
            eventTarget: null,
            acquireVsCodeApi: () => ({ postMessage: msg => sent.push(msg) }),
            logger: { warn() {}, error() {} }
        }
    });
    const { bridge, rendering } = application;
    bridge.connect();
    const receive = msg => bridge.handleMessage({
        data: createVisualizationMessage("diagram", "host_to_webview", msg)
    });
    async function link(bindingId) {
        await receive({ type: "diagram-document", bindingId, fileName: "programa.clrs", trail: [] });
        await receive({
            type: "diagram-model", documentVersion: 7, wholeDocument: true, selection: null,
            sourceOrigin: { startLine: 1, startColumn: 1 },
            projection: { status: "idle", model: createDiagramModelPacket(model), errors: [], semanticDiagnostics: [] }
        });
    }
    await link(3);
    await rendering.start(options).ready;
    const first = receive({ type: "export-svg", requestId: "a", documentVersion: 7 });
    await link(4);
    pending.resolve("<svg/>");
    assert.equal((await first).handled, false);
    // Tampoco se puede pedir la captura anterior hasta que React monte el nuevo archivo.
    assert.equal((await receive({ type: "export-svg", requestId: "b", documentVersion: 7 })).handled, false);
    await rendering.start({ ...options, bindingId: 4 }).ready;
    assert.equal((await receive({ type: "export-svg", requestId: "c", documentVersion: 7 })).handled, true);
    assert.deepEqual(sent.filter(m => m.type.startsWith("svg")).map(m => [m.type, m.payload.requestId]),
        [["svg-error", "a"], ["svg-error", "b"], ["svg", "c"]]);
    application.dispose();
});

test("el adaptador indexa nodos y rutas una vez sin confundir N1 con N10", () => {
    const element = (id, data) => ({ getAttribute: name => name === "id" ? id : data });
    const one = element("flowchart-_N1-9"), ten = element("externo", "_N10");
    const path = element("_E1");
    const wrapper = { ...element("E2"), querySelector: () => path };
    let queries = 0;
    const view = indexMermaidElements({
        querySelectorAll(selector) { queries++; return selector === ".node" ? [ten, one] : [path, wrapper]; }
    });
    assert.equal(view.findNode("N1"), one);
    assert.equal(view.findNode("N10"), ten);
    assert.equal(view.findNode("N3"), null);
    assert.equal(view.findEdge("E1"), path);
    assert.equal(view.findEdge("E2"), path);
    assert.equal(view.findEdge("E3"), null);
    assert.equal(queries, 2);
});

test("la UI, el puente y la sesión no importan el adaptador ni el generador de Mermaid", () => {
    for (const file of ["App.jsx", "composition/createWebviewApplication.js", "extension/Bridge.js",
        "preview/DiagramPreview.jsx", "interaction/DiagramDomInteraction.js", "execution/DiagramPlaybackAnimation.js",
        "renderer/DiagramRenderJob.js"]) {
        const source = readFileSync(new URL("../frontend/src/" + file, import.meta.url), "utf8");
        assert.doesNotMatch(source, /(?:from\s+|import\s*\()\s*["'][^"']*(?:mermaid|builders\/|SvgExporter)/iu, file);
        assert.doesNotMatch(source, /\.flowchart-link|\.edgePath|flowchart-_/u, file);
    }
});
