import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDefaultDiagram } from "../src/api/shared/visualization.js";
import { DiagramService } from "../frontend/src/services/DiagramService.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { createDiagramLabelMeasurer } from "../frontend/src/scene/DiagramLabelMetrics.js";
import { createDiagramRenderSession } from "../frontend/src/renderer/DiagramRenderJob.js";
import { observeDiagramAppearance } from "../frontend/src/renderer/DiagramTypography.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";

const font = { fontFamily: "monospace", fontWeight: "400", fontSize: 14, lineHeight: 21 };
const mono = text => ({ width: text.length * 8, fontBoundingBoxAscent: 12, fontBoundingBoxDescent: 4 });

function sceneFor(...texts) {
    const nodes = texts.map((text, id) => ({ type: "decision", label: { id: "label:node:" + id, text } }));
    return { groups: [{ nodes, edges: [] }] };
}

function boxes(texts, options = {}) {
    const measure = createDiagramLabelMeasurer({ font, measureText: mono, ...options });
    return Object.values(measure(sceneFor(...texts)).byId);
}

test("se mide el avance del texto completo y la tinta que rebasa sus extremos", () => {
    const [narrow, wide, overhang] = boxes(["iii", "WWW", "Á"], {
        measureText: text => ({
            width: text === "iii" ? 9 : text === "WWW" ? 37.5 : 10,
            actualBoundingBoxLeft: text === "Á" ? 2 : 0
        })
    });
    assert.equal(narrow.width, 9);
    assert.equal(wide.width, 37.5);
    assert.equal(overhang.width, 14);
});

test("la envoltura respeta el límite exacto, saltos explícitos, blancos y grafemas enteros", () => {
    const [exact, separated, explicit, long, empty] = boxes([
        "1234", "a   b c", "  A\r\n\rB\n", "SinEspacios", ""
    ], { maxWidth: 32 });
    const rows = box => box.lines.map(line => line.text);
    assert.deepEqual(rows(exact), ["1234"]);
    assert.deepEqual(rows(separated), ["a   ", "b c"]);
    assert.deepEqual(rows(explicit), ["  A", "", "B", ""]);
    assert.deepEqual(rows(long), ["SinE", "spac", "ios"]);
    assert.equal(explicit.height, 84);
    assert.deepEqual(explicit.lines.map(line => line.baseline), [14.5, 35.5, 56.5, 77.5]);
    assert.deepEqual(empty, { lines: [], width: 0, height: 0 });

    const graphemes = ["a\u0301", "👨‍👩‍👧", "🇲🇽", "x"];
    const [wide] = boxes([graphemes.join("")], { maxWidth: 8 });
    assert.deepEqual(rows(wide), graphemes);
    assert.equal(wide.width, mono(graphemes[1]).width);
});

test("la caja tipográfica reserva la altura de glifos altos sin mover las otras líneas", () => {
    const [box] = boxes(["A\n🛒\nB"], { measureText: text => text === "🛒"
        ? { width: 30, actualBoundingBoxAscent: 21, actualBoundingBoxDescent: 9 } : mono(text) });
    assert.equal(box.height, 72);
    assert.deepEqual(box.lines.map(line => line.baseline), [14.5, 42, 65.5]);
});

test("el mínimo es de la figura, no del texto, y una unión no reserva área de texto", () => {
    const scene = sceneFor("x", "x", "x", "x", "x", "x", "x", "x", "");
    const [group] = scene.groups;
    group.title = { id: "title", text: "x" };
    group.edges.push({ label: { id: "yes", text: "x" } }, { label: null });
    const types = ["process", "start", "call", "return", "read", "write", "preparation", "decision", "merge"];
    group.nodes.forEach((node, i) => { node.type = types[i]; });
    const measure = createDiagramLabelMeasurer({ font, measureText: text => ({ width: text.length * 10 }) });
    const { byId } = measure(scene);
    assert.equal(byId.title.width, 10);
    assert.equal(byId.yes.width, 10);
    for (const { label, type } of group.nodes) {
        const box = byId[label.id];
        assert.equal(box.width, type === "decision" ? 10 : type === "merge" ? 0 : 120);
        if (type !== "merge") { assert.equal(box.lines[0].text, "x"); }
    }
    const small = createDiagramLabelMeasurer({ font, measureText: text => ({ width: text.length * 5 }) });
    assert.equal(small(scene).byId[group.nodes[0].label.id].width, 96);
});

test("la tabla cubre el corpus visible de ejecución y rendimiento, es inmutable y transferible", () => {
    const execution = JSON.parse(readFileSync(new URL("./fixtures/diagram-execution-corpus.v1.json", import.meta.url), "utf8"));
    const sources = [...diagramPerformanceCorpus.map(c => c.source), ...execution.cases.map(c => c.source.join("\n"))];
    const measure = createDiagramLabelMeasurer({ font, measureText: mono });
    const service = new DiagramService();
    for (const source of sources) {
        const scene = createDiagramScene(service.buildFromSource(source).value.diagram);
        const result = measure(scene);
        assert.deepEqual(structuredClone(result), result);
        assert.ok(Object.isFrozen(result) && Object.isFrozen(result.byId) && Object.isFrozen(result.font));
        const labels = scene.groups.flatMap(group => [
            group.title, ...group.nodes.map(n => n.label), ...group.edges.map(e => e.label)
        ]).filter(Boolean);
        assert.equal(Object.keys(result.byId).length, labels.length);
        for (const label of labels) {
            const box = result.byId[label.id];
            assert.ok(Object.isFrozen(box) && Object.isFrozen(box.lines));
            assert.equal(box.lines.map(line => line.text).join(""), label.text.replace(/[\r\n]/gu, ""));
            for (const line of box.lines) {
                assert.ok(Object.isFrozen(line));
                assert.ok(line.width <= box.width && line.width <= result.maxWidth);
                assert.ok(line.baseline >= 0 && line.baseline <= box.height);
            }
        }
    }
});

test("la caché reutiliza medidas, expulsa entradas antiguas y no retiene etiquetas gigantes", () => {
    let calls = 0;
    const measure = createDiagramLabelMeasurer({ font, measureText(text) { calls++; return mono(text); } });
    const repeat = sceneFor("repetido", "repetido");
    measure(repeat);
    const initial = calls;
    measure(repeat);
    assert.equal(calls, initial);
    measure(sceneFor(...Array.from({ length: 1100 }, (_, i) => String(i))));
    measure(repeat);
    assert.equal(calls, initial + 1101);
    const big = sceneFor("a".repeat(66000));
    const content = measure(big).byId["label:node:0"];
    assert.equal(content.lines.map(line => line.text).join(""), big.groups[0].nodes[0].label.text);
    const after = calls;
    measure(big);
    assert.ok(calls > after);
});

function panel() {
    const style = { fontFamily: "monospace", fontSize: "14px", fontWeight: "400", lineHeight: "21px" };
    const fonts = new EventTarget();
    fonts.ready = Promise.resolve();
    const state = { fonts, style, contexts: [], observers: 0 };
    const document = {
        fonts, body: {}, documentElement: {},
        defaultView: {
            getComputedStyle() { return style; },
            MutationObserver: class {
                constructor(notify) { state.notify = notify; }
                observe() { state.observers++; }
                disconnect() { state.observers = 0; }
            }
        },
        createElement(tag) {
            assert.equal(tag, "canvas");
            const context = { measureText: mono };
            state.contexts.push(context);
            return { getContext: () => context };
        }
    };
    state.container = { ownerDocument: document };
    return state;
}

function view() {
    return {
        svgElement: {}, findNode() {}, findEdge() {}, exportSvg() {}, dispose() {},
        viewport: {
            getSnapshot() {}, subscribe() {}, panToPoint() {}, setLeftInset() {},
            fitAll() {}, centerNode() {}, focusNode() {}
        }
    };
}

test("la medición es opcional, espera las fuentes y no trabaja para una revisión cancelada", async () => {
    const state = panel();
    const pending = Promise.withResolvers();
    state.fonts.ready = pending.promise;
    let cancelled;
    const session = createDiagramRenderSession({
        async render({ documentVersion, measureLabels, measureFigures, resolvePorts, resolveLayout }) {
            if (documentVersion === 1) {
                cancelled = await Promise.all([resolveLayout(), resolvePorts(), measureFigures(), measureLabels()]);
            }
            return view();
        }
    }, {
        layout() { assert.fail("No se debe solicitar distribución si se cancela la medición."); },
        dispose() {}
    });
    const options = { container: state.container, model: createDefaultDiagram() };
    const first = session.start({ ...options, documentVersion: 1 });
    await session.start({ ...options, documentVersion: 2 }).ready;
    assert.equal(await first.ready, null);
    assert.deepEqual(cancelled, [null, null, null, null]);
    assert.equal(state.contexts.length, 0);
    pending.resolve();
    session.dispose();
});

test("se comparte sólo la medida vigente, no la de otra fuente, carga o documento", async () => {
    const state = panel();
    const session = createDiagramRenderSession({
        async render({ measureLabels, measureFigures, resolvePorts, scene }) {
            const connections = resolvePorts();
            assert.equal(resolvePorts(), connections);
            const figures = measureFigures();
            assert.equal(measureFigures(), figures);
            const promise = measureLabels();
            assert.equal(measureLabels(), promise);
            const table = await promise;
            const [start] = scene.groups[0].nodes;
            assert.equal(table.byId[start.label.id].lines[0].text, "Inicio");
            const terminal = (await figures).byId[start.id];
            assert.equal(terminal.labelBox.width, table.byId[start.label.id].width);
            assert.equal(terminal.shape, "terminal");
            const ports = await connections;
            const port = ports.byId[ports.byNodeId[start.id][0]];
            assert.equal(port.end, "source");
            assert.equal(port.y, terminal.height);
            return view();
        }
    });
    const start = panel => session.start({ model: createDefaultDiagram(), container: panel.container }).ready;
    await start(state);
    await start(state);
    assert.equal(state.contexts.length, 1);
    state.style.fontWeight = "700";
    await start(state);
    assert.equal(state.contexts[1].font, "700 14px monospace");
    state.fonts.ready = Promise.resolve();
    await start(state);
    assert.equal(state.contexts.length, 3);
    const other = panel();
    await start(other);
    assert.equal(other.contexts.length, 1);
    session.dispose();
});

test("los temas fijos responden a la fuente; el adaptativo también responde al color", () => {
    for (const trackColors of [true, false]) {
        const state = panel();
        let revisions = 0;
        const dispose = observeDiagramAppearance(state.container, trackColors, () => revisions++);
        assert.equal(state.observers, 2);
        state.notify();
        const initial = Number(trackColors);
        assert.equal(revisions, initial);
        for (const [key, value] of Object.entries({
            fontFamily: "sans-serif", fontSize: "22px", fontWeight: "700", lineHeight: "33px"
        })) {
            state.style[key] = value;
            state.notify();
        }
        state.fonts.dispatchEvent(new Event("loadingdone"));
        state.fonts.dispatchEvent(new Event("loadingerror"));
        assert.equal(revisions, initial + 6);
        dispose();
        state.fonts.dispatchEvent(new Event("loadingdone"));
        assert.equal(revisions, initial + 6);
        assert.equal(state.observers, 0);
    }
});

test("las dimensiones inválidas no pasan a la geometría", () => {
    assert.throws(() => boxes(["a"], { maxWidth: 0 }), /Dimensiones/);
    assert.throws(() => boxes(["a"], { font: { ...font, lineHeight: Infinity } }), /Dimensiones/);
    assert.throws(() => boxes(["a"], { measureText: () => ({ width: NaN }) }), /Ancho/);
});
