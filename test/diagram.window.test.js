import { test } from "node:test";
import assert from "node:assert/strict";
import { crossesArea, followViewport, getExtent, overlaps, toExtent } from "../frontend/src/renderer/DrawingWindow.js";
import { drawNativeSvg } from "../frontend/src/renderer/NativeSvgDrawing.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { getTheme } from "../frontend/src/themes/ThemeManager.js";
import { prepare, project } from "./fixtures/diagram-layout.js";
import { createDiagramLayout } from "../frontend/src/layout/DiagramLayout.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";
import { createRandom, createRandomProgram } from "./fixtures/diagram-random-programs.js";
import { createSvgDocument, flatten, mountedPieces } from "./fixtures/svg-document.js";

const { theme } = getTheme("classic");
const sample = id => diagramPerformanceCorpus.find(c => c.id === id).source;

async function read(t, source, options) {
    const input = prepare(createDiagramScene(project(source), options));
    return { ...input, theme, layout: createDiagramLayout(input) };
}
const all = (element, name) => element.children.flatMap(child => [...(child.name === name ? [child] : []), ...all(child, name)]);
const ids = map => [...map.keys()];

/** Lo que debe estar montado, calculado aparte: cada pieza que toca el área. */
function expected({ scene, layout }, area) {
    const curved = scene.connectionStyle === "curved";
    const nodes = [], edges = [];
    for (const { nodes: figures, edges: links } of layout.groups) {
        for (const figure of figures) { if (overlaps(toExtent(figure), area)) { nodes.push(figure.id); } }
        for (const { id, points } of links) {
            const stride = curved && points.length > 2 ? 3 : 1;
            let touches = false;
            for (let i = 0; i + stride < points.length; i += stride) { touches ||= overlaps(getExtent(points.slice(i, i + stride + 1)), area); }
            if (touches) { edges.push(id); }
        }
    }
    return { nodes, edges };
}

test("una flecha se monta si alguno de sus tramos toca el área, aunque sus extremos estén fuera", () => {
    const area = { left: 100, top: 100, right: 200, bottom: 200 };
    const p = (x, y) => ({ x, y });
    // Atraviesa de lado a lado.
    assert.equal(crossesArea([p(0, 150), p(300, 150)], false, area), true);
    // La vuelta de un ciclo rodea el área sin tocarla, aunque su recuadro la contenga.
    const around = [p(50, 50), p(250, 50), p(250, 250), p(50, 250)];
    assert.equal(overlaps(getExtent(around), area), true);
    assert.equal(crossesArea(around, false, area), false);
    // Los controles de una curva acotan por dónde pasa.
    assert.equal(crossesArea([p(0, 0), p(0, 150), p(150, 150), p(300, 150)], true, area), true);
    assert.equal(crossesArea([p(0, 0), p(20, 10), p(40, 20), p(60, 30), p(80, 40), p(90, 50), p(95, 60)], true, area), false);
    assert.equal(crossesArea([p(0, 150), p(300, 150)], true, area), true);
});

test("la vista sólo cambia lo montado al salir del margen, al sobrar casi todo o al dejar de leerse", () => {
    let notify;
    const calls = [];
    const snapshot = (x, y, realZoom, width = 1000, height = 500) => ({ pan: { x, y }, sizes: { width, height, realZoom } });
    const stop = followViewport({ subscribe(listener) {
        notify = listener;
        listener(snapshot(0, 0, 0.01));
        return () => { notify = null; };
    } }, 14, (area, detailed) => calls.push([area, detailed]));
    assert.equal(calls.length, 0, "El ajuste previo al encuadre no monta nada");
    notify(snapshot(0, 0, 1));
    assert.deepEqual(calls, [[{ left: -500, top: -250, right: 1500, bottom: 750 }, true]]);
    for (const [x, y] of [[400, 0], [-499, 200], [0, -249]]) { notify(snapshot(x, y, 1)); }
    assert.equal(calls.length, 1, "Dentro del margen no hay nada que hacer");
    notify(snapshot(-501, 0, 1));
    assert.equal(calls.length, 2);
    // Acercar poco conserva lo montado; acercar mucho deja de más.
    notify(snapshot(-501, 0, 1.5));
    assert.equal(calls.length, 2);
    notify(snapshot(-3000, -400, 4));
    assert.equal(calls.length, 3);
    // A menos de 3 px de alto un texto no se lee.
    notify(snapshot(0, 0, 0.215));
    assert.equal(calls.at(-1)[1], true);
    notify(snapshot(0, 0, 0.21));
    assert.equal(calls.at(-1)[1], false);
    const count = calls.length;
    for (const sizes of [[0, 0], [1000, 0]]) { notify(snapshot(0, 0, 1, ...sizes)); }
    assert.equal(calls.length, count, "Un panel oculto no tiene área");
    stop();
    assert.equal(notify, null);
});

test("sólo se monta lo que toca el área, en el mismo orden que el dibujo completo", async t => {
    const random = createRandom(5);
    for (const [i, options] of [{}, { direction: "LR", connectionStyle: "orthogonal" }, { connectionStyle: "straight" }].entries()) {
        const input = await read(t, sample("functions-20") + "\n\n" + createRandomProgram(i + 1, 40), options);
        const drawing = drawNativeSvg(createSvgDocument(), input, { limit: 10 });
        assert.equal(drawing.isWindowed(), true);
        assert.equal(all(drawing.svgElement, "path").length, 1, "Sólo la punta de flecha: aún no hay área");
        const { width, height } = input.layout;
        for (let step = 0; step < 40; step++) {
            const [w, h] = [50 + random(width / 2), 50 + random(height / 2)];
            const left = random(width) - 50, top = random(height) - 50;
            const area = { left, top, right: left + w, bottom: top + h };
            const before = mountedPieces(drawing, input.scene);
            drawing.setArea(area, true);
            const now = mountedPieces(drawing, input.scene);
            const should = expected(input, area);
            assert.deepEqual(ids(now.nodes), should.nodes);
            assert.deepEqual(ids(now.edges), should.edges);
            // Lo que sigue a la vista conserva su elemento.
            for (const kind of ["nodes", "edges"]) {
                for (const [id, element] of now[kind]) { if (before[kind].has(id)) { assert.equal(element, before[kind].get(id)); } }
            }
            const whole = drawNativeSvg(createSvgDocument(), input);
            const order = root => all(root, "g").filter(({ attrs }) => /^node /u.test(attrs.class)).map(({ attrs }) => attrs.transform);
            const places = order(drawing.svgElement);
            assert.deepEqual(order(whole.svgElement).filter(place => places.includes(place)), places);
            // Sin duplicados ni restos: tantas figuras como las que se conocen.
            assert.equal(places.length, now.nodes.size);
        }
    }
});

test("lo que no está montado sigue teniendo caja y figura en la miniatura y el archivo", async t => {
    const input = await read(t, sample("functions-20"));
    const drawing = drawNativeSvg(createSvgDocument(), input, { limit: 10 });
    const whole = drawNativeSvg(createSvgDocument(), input);
    drawing.setArea({ left: 0, top: 0, right: 1, bottom: 1 }, true);
    const figures = input.layout.groups.flatMap(group => group.nodes);
    assert.ok(mountedPieces(drawing, input.scene).nodes.size < 3);
    for (const { id, x, y, width, height } of figures) {
        assert.equal(drawing.hasNode(id), true);
        assert.deepEqual(drawing.getNodeBox(id), { x, y, width, height });
    }
    assert.deepEqual([drawing.hasNode("N9999"), drawing.getNodeBox("N9999"), drawing.findNode("N9999")], [false, null, null]);
    assert.equal(drawing.getNodeBoxes().length, figures.length);
    assert.deepEqual(drawing.getShapes(), whole.getShapes());
});

test("de lejos se montan contornos sin texto; al acercarse vuelven sobre los mismos elementos", async t => {
    const input = await read(t, sample("catalog"));
    const drawing = drawNativeSvg(createSvgDocument(), input, { limit: 5 });
    const everything = { left: -1e5, top: -1e5, right: 1e5, bottom: 1e5 };
    const total = input.layout.groups.flatMap(group => group.nodes).length;
    drawing.setArea(everything, false);
    const far = mountedPieces(drawing, input.scene);
    assert.equal(far.nodes.size, total);
    assert.equal(all(drawing.svgElement, "text").length, 0);
    assert.equal(drawing.isDetailed(ids(far.nodes)[0]), false);
    // Una pieza que alguien necesita está completa también de lejos.
    drawing.keep("focus", [ids(far.nodes)[1]]);
    assert.equal(all(drawing.svgElement, "text").length, 1);
    assert.equal(drawing.isDetailed(ids(far.nodes)[1]), true);
    drawing.keep("focus", []);
    drawing.setArea(everything, true);
    for (const [id, element] of mountedPieces(drawing, input.scene).nodes) { assert.equal(element, far.nodes.get(id)); }
    assert.deepEqual(flatten(drawing.svgElement), flatten(drawNativeSvg(createSvgDocument(), input).svgElement));
    // Los colores nuevos llegan a los contornos.
    drawing.setArea(everything, false);
    const dark = getTheme("dark").theme;
    drawing.applyTheme(dark);
    const [process] = input.scene.groups.flatMap(group => group.nodes).filter(node => node.type === "process");
    assert.equal(drawing.findNode(process.id).attrs.fill, dark.nodes.process.fill);
});

test("una revisión nueva en un dibujo por partes equivale a dibujarla de nuevo con la misma vista", async t => {
    const random = createRandom(3);
    let source = sample("functions-20");
    const drawing = drawNativeSvg(createSvgDocument(), await read(t, source), { limit: 20 });
    const seen = new Map();
    // Un cambio de escena no se anuncia: ahí se vuelve a enlazar todo.
    const resync = ({ scene }) => {
        seen.clear();
        const { nodes, edges } = mountedPieces(drawing, scene);
        for (const [id, element] of [...nodes, ...edges]) { seen.set(id, element); }
    };
    drawing.onMounted(({ nodes, edges, removed }) => {
        for (const { id, element } of removed) {
            assert.equal(seen.get(id), element, "Se avisa de cada pieza retirada una vez");
            seen.delete(id);
        }
        for (const id of nodes) { seen.set(id, drawing.findNode(id)); }
        for (const id of edges) { seen.set(id, drawing.findEdge(id)); }
    });
    for (let step = 0; step < 25; step++) {
        const lines = source.split("\n");
        const headers = lines.map((line, i) => line.endsWith("(n)") ? i : -1).filter(i => i >= 0);
        lines.splice(headers[random(headers.length)] + 1, 0, `    n = ${random(10 ** random(8))}`);
        source = lines.join("\n");
        const input = await read(t, source, { direction: step % 7 === 6 ? "LR" : "TB" });
        const area = { left: random(1500), top: random(900), right: 2000 + random(500), bottom: 1000 + random(500) };
        const detailed = random(4) > 0;
        drawing.prepare(input)();
        resync(input);
        drawing.setArea(area, detailed);
        const fresh = drawNativeSvg(createSvgDocument(), input, { limit: 20 });
        fresh.setArea(area, detailed);
        assert.deepEqual(flatten(drawing.svgElement), flatten(fresh.svgElement), `Paso ${step}`);
        drawing.setArea({ ...area, left: area.left - 400 }, detailed);
        // Quien sigue los avisos conoce exactamente lo que hay montado.
        const { nodes, edges } = mountedPieces(drawing, input.scene);
        assert.equal(seen.size, nodes.size + edges.size);
        for (const [id, element] of [...nodes, ...edges]) { assert.equal(seen.get(id), element, id); }
    }
});

test("al pasar de pocas a muchas figuras, y al volver, cambia de montar todo a montar una parte", async t => {
    const drawing = drawNativeSvg(createSvgDocument(), await read(t, "a = 1\nb = 2"), { limit: 4 });
    const area = { left: 0, top: 0, right: 400, bottom: 120 };
    drawing.setArea(area, true);
    assert.equal(drawing.isWindowed(), false);
    assert.equal(all(drawing.svgElement, "rect").length, 4);
    const long = await read(t, Array(30).fill("a = 1").join("\n"));
    drawing.prepare(long)();
    assert.equal(drawing.isWindowed(), true);
    assert.deepEqual(ids(mountedPieces(drawing, long.scene).nodes), expected(long, area).nodes);
    drawing.prepare(await read(t, "a = 1\nb = 2"))();
    assert.equal(all(drawing.svgElement, "rect").length, 4);
});

test("mantener una pieza no depende del área y cada motivo se suelta por separado", async t => {
    const input = await read(t, Array(60).fill("a = 1").join("\n"));
    const drawing = drawNativeSvg(createSvgDocument(), input, { limit: 10 });
    const order = input.scene.groups[0].nodes.map(node => node.id);
    drawing.setArea({ left: 0, top: 0, right: 300, bottom: 100 }, true);
    const near = ids(mountedPieces(drawing, input.scene).nodes);
    drawing.keep("focus", [order[40], order[41]]);
    drawing.keep("playback", [order[41], order[50], "E999"]);
    assert.deepEqual(ids(mountedPieces(drawing, input.scene).nodes), [...near, order[40], order[41], order[50]]);
    const element = drawing.findNode(order[41]);
    drawing.keep("playback", []);
    assert.equal(drawing.findNode(order[41]), element);
    assert.equal(drawing.findNode(order[50]), null);
    drawing.keep("focus", []);
    assert.deepEqual(ids(mountedPieces(drawing, input.scene).nodes), near);
    // Al cerrar no queda nada retenido.
    drawing.dispose();
    assert.deepEqual([drawing.hasNode(order[0]), drawing.findNode(order[0])], [false, null]);
});
