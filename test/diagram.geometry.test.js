import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readDiagram } from "./support/DiagramReading.js";
import { focusDiagram } from "../frontend/src/navigation/DiagramNavigation.js";
import { createDiagramScene, NODE_SHAPES } from "../frontend/src/scene/DiagramScene.js";
import { createDiagramLabelMeasurer } from "../frontend/src/scene/DiagramLabelMetrics.js";
import { intersectFigureOutline } from "../frontend/src/scene/DiagramOutline.js";
import { createDiagramFigureGeometry } from "../frontend/src/scene/DiagramFigureGeometry.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";

const font = { fontFamily: "monospace", fontWeight: "400", fontSize: 14, lineHeight: 21 };
const measure = createDiagramLabelMeasurer({ font, measureText: text => ({ width: text.length * 8 }) });
const project = source => readDiagram(source);

function single(shape, width = 96, height = 21) {
    const node = { id: "N1", shape, label: { id: "label:node:N1" } };
    const scene = { groups: [{ nodes: [node] }] };
    const labels = { font, byId: { [node.label.id]: { width, height } } };
    return createDiagramFigureGeometry(scene, labels).byId.N1;
}

function close(a, b) {
    assert.ok(Math.abs(a - b) < 1e-7, `${a} ≠ ${b}`);
}

// Oráculo independiente: distancia hacia el interior desde cada lado o
// arco del contorno devuelto, sin recalcular los tamaños de la figura.
function clearance({ width, height, outline, bars }, x, y) {
    if (outline.kind === "polygon") {
        const { points } = outline;
        return Math.min(...points.map((a, i) => {
            const b = points[(i + 1) % points.length];
            const dx = b.x - a.x, dy = b.y - a.y;
            return (dx * (y - a.y) - dy * (x - a.x)) / Math.hypot(dx, dy);
        }));
    }
    if (outline.radius > 0) {
        const dx = Math.max(0, Math.abs(x - width / 2) - (width / 2 - outline.radius));
        return outline.radius - Math.hypot(dx, y - height / 2);
    }
    return Math.min(y, height - y, x - (bars[0] ?? 0), (bars[1] ?? width) - x);
}

function verify(figure, label) {
    const { width, height, labelBox, outline } = figure;
    // El nombre de una estructura tiene menos margen por arriba.
    const top = figure.shape === "compartments" ? 4 : 8;
    assert.ok(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0);
    close(labelBox.x + labelBox.width / 2, width / 2);
    if (top === 8) { close(labelBox.y + labelBox.height / 2, height / 2); } else { close(labelBox.y, top); }
    assert.equal(labelBox.width, label.width);
    assert.equal(labelBox.height, label.height);
    if (outline.kind === "circle") {
        assert.equal(labelBox.width, 0);
        assert.equal(labelBox.height, 0);
        return;
    }
    for (const x of [labelBox.x, labelBox.x + label.width]) {
        for (const y of [labelBox.y, labelBox.y + label.height]) {
            assert.ok(clearance(figure, x, y) >= (y === labelBox.y ? top : 8) - 1e-7, `Sin margen en ${figure.shape} (${x}, ${y})`);
        }
    }
    if (outline.kind === "polygon") {
        for (const coordinate of ["x", "y"]) {
            const values = outline.points.map(p => p[coordinate]);
            close(Math.min(...values), 0);
            close(Math.max(...values), coordinate === "x" ? width : height);
        }
        for (const p of outline.points) {
            close(clearance(figure, p.x, p.y), 0);
        }
    }
}

test("rectángulos, llamadas y terminales respetan la altura común y la zona útil", () => {
    const rect = single("rect");
    const call = single("subroutine");
    const terminal = single("terminal");
    assert.deepEqual(rect.outline, { kind: "rect", radius: 0 });
    assert.deepEqual([rect.width, rect.height], [112, 37]);
    assert.deepEqual(call.bars, [8, call.width - 8]);
    assert.equal(call.bars[1] - call.bars[0], rect.width);
    assert.equal(terminal.outline.radius, terminal.height / 2);
    assert.ok(terminal.width > terminal.height);
    for (const shape of ["subroutine", "terminal", "hexagon", "parallelogram"]) {
        assert.equal(single(shape).height, rect.height);
        assert.equal(single(shape, 132, 63).height, rect.height + 42);
    }
});

test("rombo adaptable, hexágono con dos puntas y paralelogramo inclinado a la derecha", () => {
    const diamond = single("diamond", 640, 25);
    const { width, height, outline } = diamond;
    assert.ok(width > height);
    assert.deepEqual(outline.points, [
        { x: width / 2, y: 0 }, { x: width, y: height / 2 },
        { x: width / 2, y: height }, { x: 0, y: height / 2 }
    ]);
    const hexagon = single("hexagon");
    const hex = hexagon.outline.points;
    assert.equal(hex.length, 6);
    assert.deepEqual(hex[2], { x: hexagon.width, y: hexagon.height / 2 });
    assert.deepEqual(hex[5], { x: 0, y: hexagon.height / 2 });
    assert.equal(hex[0].x, hex[4].x);
    assert.equal(hex[1].x, hex[3].x);
    const slanted = single("parallelogram").outline.points;
    assert.equal(slanted.length, 4);
    assert.ok(slanted[0].x > slanted[3].x && slanted[0].y < slanted[3].y);
    close(slanted[0].x - slanted[3].x, slanted[1].x - slanted[2].x);
});

test("el círculo de unión no toma el mínimo de las instrucciones ni un renglón ficticio", () => {
    const dot = single("circle", 0, 0);
    assert.deepEqual(dot.outline, { kind: "circle", radius: 4 });
    assert.equal(dot.width, 8);
    assert.equal(dot.height, 8);
    assert.deepEqual(dot.bars, []);
});

test("las esquinas y los márgenes caben incluso con medidas fraccionarias, anchas y altas", () => {
    for (const shape of new Set(Object.values(NODE_SHAPES))) {
        if (shape === "circle") { continue; }
        for (const width of [1, 96, 136.375, 640, 1000.25]) {
            for (const height of [12.5, 21, 41.75, 200, 800.125]) {
                verify(single(shape, width, height), { width, height });
            }
        }
    }
});

test("corpus: una figura inmutable por nodo y ninguna por título, flecha o ámbito oculto", () => {
    const execution = JSON.parse(readFileSync(new URL("./fixtures/diagram-execution-corpus.v1.json", import.meta.url), "utf8"));
    const sources = [...diagramPerformanceCorpus.map(c => c.source), ...execution.cases.map(c => c.source.join("\n")),
        "Nodo\n    clave: Entero32\n    siguiente: Puntero\nNodo.Ver()\n    retornar 1\n"];
    const types = new Set();
    for (const source of sources) {
        const scene = createDiagramScene(project(source));
        const measurements = measure(scene);
        const figures = createDiagramFigureGeometry(scene, measurements);
        assert.ok(Object.isFrozen(figures) && Object.isFrozen(figures.byId));
        const nodes = scene.groups.flatMap(group => group.nodes);
        assert.deepEqual(Object.keys(figures.byId), nodes.map(n => n.id));
        for (const node of nodes) {
            types.add(node.type);
            const figure = figures.byId[node.id];
            assert.equal(figure.id, node.id);
            assert.equal(figure.shape, node.shape);
            assert.equal(figure.labelBox.id, node.label.id);
            assert.ok([figure, figure.bars, figure.labelBox, figure.outline].every(Object.isFrozen));
            if (figure.outline.points) {
                assert.ok(Object.isFrozen(figure.outline.points) && figure.outline.points.every(Object.isFrozen));
            }
            verify(figure, measurements.byId[node.label.id]);
        }
    }
    assert.deepEqual(types, new Set(Object.keys(NODE_SHAPES)));
});

test("la geometría local es clonable y no cambia al aislar una función o girar el flujo", () => {
    const model = project(diagramPerformanceCorpus.find(c => c.id === "catalog").source);
    const scene = createDiagramScene(model);
    const full = createDiagramFigureGeometry(scene, measure(scene));
    assert.deepEqual(structuredClone(full), full);
    assert.deepEqual(JSON.parse(JSON.stringify(full)), full);
    for (const group of scene.groups) {
        const focused = createDiagramScene(focusDiagram(model, group.id), {
            direction: "LR", connectionStyle: "orthogonal"
        });
        const isolated = createDiagramFigureGeometry(focused, measure(focused));
        assert.deepEqual(Object.keys(isolated.byId), group.nodes.map(n => n.id));
        for (const node of group.nodes) { assert.deepEqual(isolated.byId[node.id], full.byId[node.id]); }
    }
});

test("fallan las medidas incompletas, dimensiones imposibles y figuras desconocidas", () => {
    const scene = createDiagramScene(project("x = 1"));
    assert.throws(() => createDiagramFigureGeometry(scene, { font, byId: {} }), /Medidas/);
    assert.throws(() => single("circle", 1, 1), /unión/);
    assert.throws(() => single("ellipse"), /desconocida/);
    assert.throws(() => single("terminal", 22, -1), /Medidas/);
    assert.throws(() => single("rect", NaN), /Medidas/);
    assert.throws(() => single("diamond", Number.MAX_VALUE, 400), /Dimensiones/);
});

test("los rayos tocan el contorno exterior con una normal unitaria hacia fuera", () => {
    for (const shape of new Set(Object.values(NODE_SHAPES))) {
        const figure = shape === "circle" ? single(shape, 0, 0) : single(shape, 166.5, 41.25);
        // Los separadores de llamada limitan el texto, no las conexiones.
        const outside = { ...figure, bars: [] };
        for (let angle = 0; angle < 360; angle += 5) {
            const dx = Math.cos(angle * Math.PI / 180), dy = Math.sin(angle * Math.PI / 180);
            const { x, y, normal } = intersectFigureOutline(figure, dx, dy);
            close(clearance(outside, x, y), 0);
            close((x - figure.width / 2) * dy, (y - figure.height / 2) * dx);
            assert.ok((x - figure.width / 2) * dx + (y - figure.height / 2) * dy > 0);
            close(Math.hypot(normal.x, normal.y), 1);
            assert.ok(clearance(outside, x + normal.x * 0.01, y + normal.y * 0.01) < 0);
            assert.ok(clearance(outside, x - normal.x * 0.01, y - normal.y * 0.01) > 0);
        }
    }
});

test("las esquinas bisecan sus lados, los arcos siguen el radio y las barras no son bordes", () => {
    const rect = single("rect");
    const corner = intersectFigureOutline(rect, rect.width, rect.height);
    close(corner.x, rect.width);
    close(corner.y, rect.height);
    close(corner.normal.x, Math.SQRT1_2);
    close(corner.normal.y, Math.SQRT1_2);
    const diamond = single("diamond");
    assert.deepEqual(intersectFigureOutline(diamond, 0, -1).normal, { x: 0, y: -1 });
    const call = single("subroutine");
    close(intersectFigureOutline(call, -1, 0).x, 0);
    const terminal = single("terminal");
    const arc = intersectFigureOutline(terminal, 10, 1);
    close(arc.x - terminal.width + terminal.outline.radius, arc.normal.x * terminal.outline.radius);
    close(arc.y - terminal.height / 2, arc.normal.y * terminal.outline.radius);
    const io = single("parallelogram");
    close(intersectFigureOutline(io, -1, 0).x, io.outline.points[0].x / 2);
    for (const bad of [0, NaN, Infinity]) {
        assert.throws(() => intersectFigureOutline(rect, bad, 0), /Dirección/);
    }
});
