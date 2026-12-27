import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDefaultDiagram } from "../src/diagram/model/DefaultDiagram.js";
import { createDiagramModelPacket } from "../src/diagram/model/DiagramModelPacket.js";
import { createVisualizationMessage, MAX_DIAGRAM_SVG_UNITS } from "../src/api/shared/webview.js";
import { createWebviewApplication } from "../frontend/src/composition/createWebviewApplication.js";
import { createDiagramRenderSession } from "../frontend/src/renderer/DiagramRenderJob.js";
import { highlightDiagramSearch } from "../frontend/src/interaction/DiagramDomInteraction.js";
import { createDiagramView } from "./support/DiagramViewDouble.js";

const model = createDefaultDiagram();
const options = { model, bindingId: 3, documentVersion: 7, container: {}, themeConfig: {} };
const ticket = { expectedDocumentVersion: 7, bindingId: 3 };

function fakeView(label, exportSvg = () => `<svg>${label}</svg>`) {
    return createDiagramView({
        nodes: new Map([["N1", { classList: new Set(), setAttribute() {}, removeAttribute() {} }]]), exportSvg,
        releases: 0, dispose() { this.releases++; }
    });
}

test("el dibujo recibe la escena, sin el modelo de edición ni IDs deducidos del DOM", async () => {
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

test("una vista que sabe prepararse sigue a la vista hasta que el dibujo nuevo está listo", async () => {
    const log = [];
    let pending = null;
    const view = { ...fakeView("inicial"), prepare(request) {
        pending = { ...Promise.withResolvers(), request };
        return pending.promise;
    } };
    view.exportSvg = () => `<svg>${log.at(-1)}</svg>`;
    let mounts = 0;
    const session = createDiagramRenderSession({ render: () => { mounts++; return view; } });
    const start = (documentVersion, extra = {}) => session.start({ ...options, documentVersion, ...extra,
        onRetiring: (retired, kept) => { assert.equal(retired, view); log.push(`${documentVersion} ${kept ? "cambia" : "se retira"}`); },
        onRendered: () => log.push(`${documentVersion} visible`) });
    const exported = version => session.exportSvg({ ...ticket, expectedDocumentVersion: version });
    const tick = () => new Promise(resolve => setImmediate(resolve));
    await start(1).ready;
    assert.deepEqual(log, ["1 visible"]);

    // Otra revisión: nada cambia hasta que está calculada entera.
    const second = start(2);
    await tick();
    assert.equal(view.releases, 0);
    await assert.rejects(exported(1), /vigente/u);
    const waiting = exported(2);
    pending.resolve(() => log.push("2 dibujada"));
    assert.equal(await second.ready, view);
    assert.deepEqual(log.slice(1), ["1 cambia", "2 dibujada", "2 visible"]);
    assert.equal(await waiting, "<svg>2 visible</svg>");

    // La que se sustituye antes de estar lista no llega a verse.
    const third = start(3);
    await tick();
    const obsolete = pending;
    const fourth = start(4);
    await tick();
    assert.equal(obsolete.request.signal.aborted, true);
    obsolete.resolve(() => assert.fail("Dibujo obsoleto"));
    pending.resolve(() => log.push("4 dibujada"));
    assert.equal(await third.ready, null);
    assert.equal(await fourth.ready, view);
    third.dispose();
    assert.deepEqual(log.slice(4), ["2 cambia", "4 dibujada", "4 visible"]);
    assert.deepEqual([mounts, view.releases], [1, 0]);

    // Un fallo no deja un dibujo que no corresponde al programa.
    const failing = start(5);
    await tick();
    pending.reject(new Error("Error del motor"));
    await assert.rejects(failing.ready, /motor/u);
    assert.deepEqual([log.at(-1), view.releases], ["4 se retira", 1]);
    await start(6).ready;
    assert.equal(mounts, 2);
    // En otro lienzo se monta de nuevo.
    await start(7, { container: {} }).ready;
    assert.deepEqual([mounts, view.releases], [3, 2]);
    session.clear();
    session.clear();
    assert.deepEqual([log.at(-1), view.releases], ["7 se retira", 3]);
    await assert.rejects(exported(7), /vigente/u);
    const last = start(8);
    await last.ready;
    last.dispose();
    assert.equal(view.releases, 4);
    session.dispose();
    assert.equal(view.releases, 4);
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
    // Mientras se dibuja se espera a ese dibujo, no se entrega el anterior.
    const pending = a.start(options);
    assert.equal(await a.exportSvg(ticket), "<svg>a</svg>");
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

test("exportar durante un dibujo entrega el de esa revisión o falla sin quedar esperando", async () => {
    const drawings = [];
    // La misma vista sirve para la revisión siguiente.
    const draw = () => {
        const drawing = Promise.withResolvers();
        drawings.push(drawing);
        return drawing.promise;
    };
    const session = createDiagramRenderSession({ render: draw });
    const first = session.start(options);
    const result = session.exportSvg(ticket);
    // Otro dibujo de la misma revisión, como al cambiar de estilo, sustituye al primero.
    const second = session.start(options);
    const tick = () => new Promise(resolve => setImmediate(resolve));
    await tick();
    drawings[0].resolve(fakeView("anterior"));
    drawings[1].resolve(Object.assign(fakeView("nuevo\u0007\uD800"), { prepare: draw }));
    // Un literal puede contener caracteres que XML no admite.
    assert.equal(await result, "<svg>nuevo\uFFFD\uFFFD</svg>");
    assert.equal(await first.ready, null);
    await second.ready;

    const failing = session.start(options);
    const failed = session.exportSvg(ticket);
    await tick();
    drawings[2].reject(new Error("No se pudo distribuir."));
    await assert.rejects(failing.ready);
    await assert.rejects(failed);

    const stale = session.start(options);
    const obsolete = session.exportSvg(ticket);
    session.start({ ...options, documentVersion: 8 }).ready.catch(() => {});
    await assert.rejects(obsolete, /vigente/u);
    drawings[3].resolve(fakeView("tarde"));
    assert.equal(await stale.ready, null);
    session.dispose();
});

test("un fallo invalida la captura anterior, libera resultados parciales y admite reintento", async () => {
    const first = Object.assign(fakeView("antes"), { prepare: async () => { throw new Error("Sin medidas"); } });
    const invalid = Object.assign(fakeView("inválida"), { findNode: null });
    const views = [first, invalid, fakeView("después")];
    const session = createDiagramRenderSession({ render: () => views.shift() });
    await session.start(options).ready;
    await assert.rejects(session.start(options).ready, /Sin medidas/u);
    assert.equal(first.releases, 1);
    await assert.rejects(session.exportSvg(ticket));
    await assert.rejects(session.start(options).ready);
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

test("cambiar de tema repinta la vista vigente, o pide otro trabajo si no hay vista o el tema no es válido", async () => {
    const pending = Promise.withResolvers();
    const [first, dark, light] = [{ theme: 1 }, { theme: 2 }, { theme: 3 }];
    const applied = [], repainted = [];
    const view = { ...fakeView("a"), applyTheme: config => {
        if (config === light) { throw new Error("Tema inválido"); }
        applied.push(config);
    } };
    let renders = 0;
    const session = createDiagramRenderSession({ render: () => { renders++; return pending.promise; } });
    assert.equal(session.applyTheme(first), false, "Sin trabajo que repintar");
    const job = session.start({ ...options, themeConfig: first, onRepainted: current => repainted.push(current) });
    assert.equal(session.applyTheme(first), true, "El trabajo pendiente ya usa ese tema");
    assert.equal(session.applyTheme(dark), false, "Todavía no hay vista");
    pending.resolve(view);
    await job.ready;
    assert.equal(session.applyTheme(first), true);
    assert.deepEqual(applied, []);
    assert.equal(session.applyTheme(dark), true);
    assert.equal(session.applyTheme(dark), true);
    assert.deepEqual(applied, [dark]);
    assert.deepEqual(repainted, [view]);
    assert.equal(session.applyTheme(light), false);
    assert.equal(renders, 1);
    assert.equal(view.releases, 0);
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
    // Un archivo que no cabe en el canal lo dice, en lugar de parecer que no hay dibujo.
    bridge.exportSvg = async () => "x".repeat(MAX_DIAGRAM_SVG_UNITS + 1);
    await receive({ type: "export-svg", requestId: "d", documentVersion: 7 });
    assert.deepEqual(sent.filter(m => m.payload.requestId === "d").map(m => [m.type, m.payload.reason]), [["svg-error", "too-large"]]);
    application.dispose();
});

test("la UI, el puente y la sesión no importan el dibujo ni buscan en el SVG por clase", () => {
    for (const file of ["App.jsx", "composition/createWebviewApplication.js", "extension/Bridge.js",
        "preview/DiagramPreview.jsx", "interaction/DiagramDomInteraction.js", "execution/DiagramPlaybackAnimation.js",
        "renderer/DiagramRenderJob.js"]) {
        const source = readFileSync(new URL("../frontend/src/" + file, import.meta.url), "utf8");
        assert.doesNotMatch(source, /(?:from\s+|import\s*\()\s*["'][^"']*NativeSvg/iu, file);
        assert.doesNotMatch(source, /querySelector(?:All)?\([^)]*\.(?:node|diagram-edge)\b/u, file);
    }
});
