import test from "node:test";
import assert from "node:assert/strict";

import {
    ALL_DIAGRAM_SCOPE,
    focusDiagram,
    getDiagramScopes,
    normalizeSearchIndex,
    searchDiagramNodes
} from "../frontend/src/navigation/DiagramNavigation.js";
import {
    DiagramViewportController,
    getVisibleDiagramRect
} from "../frontend/src/navigation/DiagramViewport.js";
import {
    calculateMinimapGeometry,
    createDiagramMinimap,
    minimapPointToDiagram
} from "../frontend/src/navigation/DiagramMinimap.js";
import { presentDiagramStates } from "../frontend/src/presentation/DiagramStatePresenter.js";
import { createDiagramView } from "./support/DiagramViewDouble.js";

const diagram = {
    nodes: [
        node("N1", "Flujo principal"),
        node("N2", "Llamar Ordenar")
    ],
    edges: [{ from: "N1", to: "N2" }],
    subgraphs: [
        {
            id: "top_level",
            title: "Global",
            nodes: [
                node("N3", "Preparación")
            ],
            edges: []
        },
        {
            id: "function_ORDENA",
            title: "Ordenar(A)",
            nodes: [
                {
                    ...node(
                        "N4",
                        "Función RÁPIDA"
                    ),
                    reference: {
                        name: "Ordenar"
                    }
                }
            ],
            edges: []
        }
    ]
};

test("ofrece ámbitos para el flujo principal, global y cada función", () => {
    assert.deepEqual(
        getDiagramScopes(diagram),
        [
            {
                id: ALL_DIAGRAM_SCOPE,
                label: "Diagrama completo",
                type: "all"
            },
            {
                id: "__main__",
                label: "Flujo principal",
                type: "main"
            },
            {
                id: "top_level",
                label: "Flujo global",
                type: "global"
            },
            {
                id: "function_ORDENA",
                label: "Función Ordenar(A)",
                type: "function"
            }
        ]
    );
});

test("aísla un flujo sin modificar el modelo completo", () => {
    const main = focusDiagram(
        diagram,
        "__main__"
    );
    const functionFlow = focusDiagram(
        diagram,
        "function_ORDENA"
    );

    assert.equal(
        focusDiagram(
            diagram,
            ALL_DIAGRAM_SCOPE
        ),
        diagram
    );
    assert.equal(main.nodes.length, 2);
    assert.deepEqual(main.subgraphs, []);
    assert.deepEqual(functionFlow.nodes, []);
    assert.deepEqual(functionFlow.edges, []);
    assert.deepEqual(
        functionFlow.subgraphs,
        [diagram.subgraphs[1]]
    );
    assert.equal(diagram.subgraphs.length, 2);
});

test("si desaparece el flujo elegido se vuelve al completo, también desde el principal simple", () => {
    const grouped = { ...diagram, nodes: [], edges: [] };
    assert.equal(focusDiagram(grouped, "__main__"), grouped);
    const simple = { ...diagram, subgraphs: [] };
    assert.equal(focusDiagram(simple, "function_ORDENA"), simple);
    assert.equal(focusDiagram(simple, "top_level"), simple);
});

test("busca nodos sin distinguir mayúsculas ni diacríticos y recorre circularmente", () => {
    assert.deepEqual(
        searchDiagramNodes(
            diagram,
            "funcion rapida"
        ).map(item => item.id),
        ["N4"]
    );
    assert.deepEqual(
        searchDiagramNodes(
            diagram,
            "ordena"
        ).map(item => item.id),
        ["N2", "N4"]
    );
    assert.equal(
        normalizeSearchIndex(2, 2),
        0
    );
    assert.equal(
        normalizeSearchIndex(-1, 2),
        1
    );
    assert.equal(
        normalizeSearchIndex(8, 0),
        0
    );
});

const EMPTY_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const box = (x, y, width, height) => ({ x, y, width, height });

function viewer({ realZoom = 2, insets = {}, svg = {}, boxes = [], ...rest } = {}) {
    const panZoom = Object.assign(new FakePanZoom(), rest);
    panZoom.realZoom = realZoom;
    panZoom.zoomLevel = realZoom / panZoom.fitted;
    const controller = new DiagramViewportController(panZoom, svg, () => boxes);
    controller.setInsets(() => ({ ...EMPTY_INSETS, ...insets }));
    // Dónde queda en pantalla un punto del diagrama.
    const screen = (x, y) => ({ x: panZoom.panValue.x + x * panZoom.realZoom, y: panZoom.panValue.y + y * panZoom.realZoom });
    return { panZoom, controller, screen };
}
const close = (actual, expected) => {
    for (const key of Object.keys(expected)) { assert.ok(Math.abs(actual[key] - expected[key]) < 1e-6, JSON.stringify([actual, expected])); }
};

test("por largo que sea un programa siempre se puede ampliar hasta leerlo", () => {
    // Mil figuras seguidas: 24 veces el ajuste completo no llegaría a la mitad del tamaño normal.
    const { panZoom, controller } = viewer({ realZoom: 0.006, fitted: 0.006 });
    controller.fitReadable(box(0, 0, 100, 40));
    close(panZoom, { realZoom: 0.72 });
    controller.focusNode(box(0, 0, 100, 40));
    assert.ok(panZoom.realZoom > 2);
    assert.ok(Math.abs(panZoom.maximum * panZoom.fitted - 4) < 1e-6, "El tope de la rueda es el 400 %");
    // En un programa corto el tope sigue siendo relativo a su ajuste.
    const small = viewer();
    small.controller.fitAll();
    assert.equal(small.panZoom.maximum, 24);
});

test("el controlador centraliza ajuste, enfoque y limpieza sin conocer el motor", () => {
    const { panZoom, controller, screen } = viewer();
    const snapshots = [];
    const unsubscribe = controller.subscribe(snapshot => snapshots.push(snapshot));
    controller.fitAll();
    // El diagrama de 1000 × 800 se centra completo en 800 × 600.
    assert.ok(panZoom.realZoom * 1000 <= 800 && panZoom.realZoom * 800 <= 600);
    close(screen(500, 400), { x: 400, y: 300 });
    assert.equal(controller.focusNode(box(100, 50, 100, 50)), true);
    close(screen(150, 75), { x: 400, y: 300 });
    controller.panToPoint({ x: 250, y: 125 });
    close(screen(250, 125), { x: 400, y: 300 });
    const { zoomLevel } = panZoom;
    assert.equal(controller.centerNode(box(0, 0, 10, 10)), true);
    assert.equal(panZoom.zoomLevel, zoomLevel, "Centrar no cambia el zoom");
    assert.equal(controller.centerNode(null), false);
    assert.ok(snapshots.length >= 5);
    unsubscribe();
    controller.dispose();
    controller.dispose();
    assert.equal(panZoom.destroyCount, 1);
});

test("una función se muestra entera si cabe, y si no, por la figura que interesa", () => {
    const { panZoom, controller, screen } = viewer({ realZoom: 1, insets: { top: 100, bottom: 100 } });
    // Cabe en los 800 × 400 libres: se mueve lo justo.
    assert.equal(controller.showFlow(box(0, 0, 300, 350), box(100, 300, 50, 20)), true);
    close(screen(0, 0), { x: 12, y: 112 });
    const { panValue } = panZoom;
    controller.showFlow(box(0, 0, 300, 350), box(100, 300, 50, 20));
    assert.equal(panZoom.panValue, panValue, "Ya se ve: no se mueve");
    // No cabe: se centra la figura, o se ve el inicio si no hay ninguna.
    controller.showFlow(box(0, 0, 300, 900), box(100, 800, 50, 20));
    close(screen(125, 810), { x: 400, y: 300 });
    controller.showFlow(box(0, 0, 300, 900));
    close(screen(0, 0), { y: 112 });
    assert.equal(controller.showFlow(null), false);
});

test("una función no queda debajo del minimapa si hay otro sitio", () => {
    const minimap = { left: 600, right: 790, top: 400, bottom: 495 };
    const insets = { top: 100, bottom: 100, obstacles: [minimap, { left: -50, right: -10, top: 0, bottom: 50 }] };
    const { controller, screen } = viewer({ realZoom: 1, insets });

    // Se veía entera, pero tapada: sube, que es lo que menos la mueve.
    controller.panToPoint({ x: 0, y: 0 });
    controller.showFlow(box(150, 0, 200, 160));
    close(screen(350, 160), { x: 750, y: 388 });
    // Alta y estrecha sólo cabe a un lado.
    controller.showFlow(box(300, 0, 200, 350));
    assert.ok(screen(500, 0).x <= minimap.left && screen(0, 350).y > minimap.top);
    // Ancha y baja sólo cabe encima.
    controller.showFlow(box(0, 0, 700, 200));
    assert.ok(screen(0, 200).y <= minimap.top && screen(0, 0).y >= 100);
    // Sin sitio libre, la figura que interesa se ve en el centro.
    controller.showFlow(box(0, 0, 700, 350), box(600, 300, 50, 20));
    close(screen(625, 310), { x: 400, y: 300 });
});

test("ajustar y centrar usan el espacio que no cubren las barras", () => {
    const insets = { top: 60, right: 200, bottom: 40, left: 0 };
    const { panZoom, controller, screen } = viewer({ insets });
    controller.fitAll();
    const [start, end] = [screen(0, 0), screen(1000, 800)];
    assert.ok(start.x >= 0 && start.y >= 60 && end.x <= 600 && end.y <= 560);
    controller.centerNode(box(300, 300, 100, 100));
    close(screen(350, 350), { x: 300, y: 310 });
    // Las barras se miden al mover la vista, no al montarla.
    insets.right = 0;
    controller.centerNode(box(300, 300, 100, 100));
    close(screen(350, 350), { x: 400, y: 310 });
    // Un panel no puede dejar sin espacio útil: se conserva la mitad.
    insets.left = 5000;
    controller.panToPoint({ x: 0, y: 0 });
    assert.equal(controller.getArea().width, 400);
    assert.ok(panZoom.realZoom > 0);
});

test("un recuadro flotante sólo reduce el ajuste si queda sobre una figura", () => {
    const obstacle = { left: 580, right: 800, top: 460, bottom: 600 };
    const fit = nodes => {
        const { panZoom, controller, screen } = viewer({ insets: { obstacles: [obstacle] }, boxes: nodes });
        controller.fitAll();
        return { zoom: panZoom.realZoom, screen };
    };
    const clear = fit([box(0, 0, 100, 50)]);
    const covered = fit([box(0, 0, 100, 50), box(900, 750, 100, 50)]);
    assert.ok(covered.zoom < clear.zoom);
    const { x, y } = covered.screen(900, 750), end = covered.screen(1000, 800);
    assert.ok(end.x <= obstacle.left || end.y <= obstacle.top || x >= obstacle.right || y >= obstacle.bottom);
});

test("con varios recuadros flotantes el ajuste sigue centrado en lugar de arrinconarse", () => {
    // Un aviso ancho abajo y el minimapa en la esquina, con un dibujo alto.
    const obstacles = [{ left: 150, right: 550, top: 440, bottom: 590 }, { left: 590, right: 790, top: 420, bottom: 590 }];
    const { panZoom, controller, screen } = viewer({ insets: { obstacles }, boxes: [box(0, 0, 100, 50), box(0, 1950, 100, 50), box(300, 1000, 100, 50)] });
    panZoom.getSizes = function getSizes() {
        return { width: 800, height: 600, realZoom: this.realZoom, viewBox: { x: 0, y: 0, width: 400, height: 2000 } };
    };
    controller.fitAll();
    assert.ok(screen(0, 2000).y <= 440, "Queda encima del aviso");
    assert.equal(Math.round(screen(200, 0).x), 400, "Centrado a lo ancho");
});

test("en un panel pequeño los recuadros flotantes no dejan el dibujo sin espacio", () => {
    const zoomWith = obstacles => {
        const { panZoom, controller } = viewer({ insets: { obstacles }, boxes: [box(0, 0, 1000, 800)] });
        controller.fitAll();
        return panZoom.realZoom;
    };
    const free = zoomWith([]);
    // Cubre casi todo: ceder su franja dejaría un dibujo ilegible.
    assert.equal(zoomWith([{ left: 5, right: 795, top: 100, bottom: 590 }]), free);
    // Con muchos recuadros la búsqueda termina y conserva al menos la mitad.
    const many = Array.from({ length: 4 }, (_, i) => ({ left: 100 * i, right: 100 * i + 380, top: 380 + 20 * i, bottom: 600 }));
    assert.ok(zoomWith(many) >= free / 2 - 0.05);
});

test("el encuadre inicial conserva un tamaño legible en diagramas grandes y no amplía los demás", () => {
    const large = viewer({ realZoom: 0.24 });
    large.panZoom.getSizes = function getSizes() {
        return { width: 800, height: 600, realZoom: this.realZoom, viewBox: { x: 0, y: 0, width: 6000, height: 9000 } };
    };
    const visible = () => {
        const { x, y } = large.panZoom.getPan();
        return { left: -x / 0.72, top: -y / 0.72, right: (800 - x) / 0.72, bottom: (600 - y) / 0.72 };
    };
    large.controller.fitReadable();
    close(large.panZoom, { realZoom: 0.72 });
    assert.equal(large.controller.framing, "free", "No se ve completo: moverlo no debe reajustarlo");
    // Se abre por el principio del programa, esté donde esté, sin enseñar lo de fuera.
    for (const [start, seen] of [
        [box(40, 20, 120, 40), { left: -12 / 0.72, top: -12 / 0.72 }],
        [box(3000, 20, 120, 40), { left: 3060 - 400 / 0.72, top: -12 / 0.72 }],
        [box(20, 5000, 120, 40), { left: -12 / 0.72, top: 5020 - 300 / 0.72 }],
        [box(5900, 8950, 90, 40), { right: 6000 + 12 / 0.72, bottom: 9000 + 12 / 0.72 }]
    ]) {
        large.controller.fitReadable(start);
        const now = visible();
        for (const [side, value] of Object.entries(seen)) { assert.ok(Math.abs(now[side] - value) < 1e-6, side + " " + now[side] + " " + value); }
    }
    const small = viewer();
    small.controller.fitReadable(box(0, 0, 10, 10));
    assert.ok(small.panZoom.realZoom >= 0.5);
    assert.equal(small.controller.framing, "fit");
    const { realZoom } = small.panZoom;
    small.controller.fitAll();
    close(small.panZoom, { realZoom });
});

test("otro dibujo continúa el encuadre: misma escala y la figura en la misma posición", () => {
    const before = viewer({ realZoom: 1.4 });
    before.controller.panToPoint({ x: 420, y: 330 });
    const position = before.screen(425, 325);
    const frame = before.controller.captureFrame([["lejos", box(900, 700, 50, 50)], ["cerca", box(400, 300, 50, 50)]]);
    assert.deepEqual(frame.anchors.map(({ key }) => key), ["cerca", "lejos"]);

    // La figura próxima se movió de sitio en la distribución nueva.
    const after = viewer({ realZoom: 0.5 });
    assert.equal(after.controller.restoreFrame(frame, key => key === "cerca" ? box(700, 100, 50, 50) : null), true);
    close(after.panZoom, { realZoom: 1.4 });
    close(after.screen(725, 125), position);
    // Sin la próxima se usa la siguiente que exista.
    const other = viewer();
    assert.equal(other.controller.restoreFrame(frame, key => key === "lejos" ? box(0, 0, 50, 50) : null), true);
    close(other.screen(25, 25), before.screen(925, 725));
    assert.equal(viewer().controller.restoreFrame(frame, () => null), false);

    // Si se veía completo no hay posición que conservar: se vuelve a ajustar.
    before.controller.fitAll();
    assert.deepEqual(before.controller.captureFrame([]), { framing: "fit" });
    assert.equal(after.controller.restoreFrame({ framing: "fit" }, () => box(0, 0, 1, 1)), false);
    assert.equal(after.controller.restoreFrame(null, () => box(0, 0, 1, 1)), false);
    before.controller.handleMove();
    assert.equal(before.controller.captureFrame([]).framing, "free");
});

test("al redimensionar el panel sigue centrado el mismo punto, o el diagrama completo", () => {
    let notify;
    const container = { clientWidth: 800, clientHeight: 600 };
    const svg = { parentElement: container, ownerDocument: { defaultView: { ResizeObserver: class {
        constructor(callback) { notify = callback; }
        observe(target) { assert.equal(target, container); }
        disconnect() { this.constructor.closed = true; }
    } } } };
    const { panZoom, controller, screen } = viewer({ svg });
    panZoom.resizeEffect = () => { panZoom.width = container.clientWidth; panZoom.height = container.clientHeight; };
    controller.panToPoint({ x: 640, y: 200 });
    const { realZoom } = panZoom;
    const calls = panZoom.panCalls.length;
    notify();
    assert.equal(panZoom.panCalls.length, calls, "El primer aviso no trae un cambio");
    Object.assign(container, { clientWidth: 500, clientHeight: 900 });
    notify();
    close(screen(640, 200), { x: 250, y: 450 });
    close(panZoom, { realZoom });
    controller.fitAll();
    Object.assign(container, { clientWidth: 1000, clientHeight: 800 });
    notify();
    const end = screen(1000, 800);
    assert.ok(end.x > 900 && end.x <= 1000 && end.y <= 800, "Se vuelve a ajustar");
    // Un panel oculto mide cero: no debe perder el encuadre.
    Object.assign(container, { clientWidth: 0, clientHeight: 0 });
    const kept = panZoom.panCalls.length;
    notify();
    assert.equal(panZoom.panCalls.length, kept);
});

test("calcula el área visible y la navegación por minimapa", () => {
    const snapshot = {
        pan: {
            x: -200,
            y: -100
        },
        zoom: 1,
        sizes: {
            width: 400,
            height: 200,
            realZoom: 2,
            viewBox: {
                x: 0,
                y: 0,
                width: 400,
                height: 200
            }
        }
    };

    assert.deepEqual(
        getVisibleDiagramRect(snapshot),
        {
            x: 100,
            y: 50,
            width: 200,
            height: 100
        }
    );
    assert.deepEqual(
        calculateMinimapGeometry(
            snapshot,
            200,
            100
        ).viewport,
        {
            x: 50,
            y: 25,
            width: 100,
            height: 50
        }
    );
    assert.deepEqual(
        minimapPointToDiagram(
            snapshot,
            200,
            100,
            100,
            50
        ),
        {
            x: 200,
            y: 100
        }
    );
});

function minimapFixture(t) {
    const calls = [];
    const record = name => (...args) => { calls.push([name, ...args]); };
    class Path2D {
        constructor(d) { this.parts = d ? [d] : []; }
    }
    for (const name of ["roundRect", "lineTo", "closePath", "arc", "ellipse", "moveTo", "addPath"]) {
        Path2D.prototype[name] = function add(...args) { this.parts.push([name, ...args]); };
    }
    const previous = globalThis.Path2D;
    globalThis.Path2D = Path2D;
    t.after(() => { globalThis.Path2D = previous; });
    const context = Object.assign(Object.fromEntries(["setTransform", "save", "restore", "transform"].map(name => [name, record(name)])), {
        fill(path) { calls.push(["fill", path, this.fillStyle]); }, stroke(path) { calls.push(["stroke", path, this.strokeStyle, this.lineWidth]); }
    });
    const element = () => ({ style: {}, setAttribute() {}, getContext: () => context });
    const window = { devicePixelRatio: 2 };
    const frames = [];
    window.requestAnimationFrame = callback => frames.push(callback);
    window.cancelAnimationFrame = id => { if (id) { frames[id - 1] = () => {}; } };
    const nextFrame = () => { for (const callback of frames.splice(0)) { callback(); } };
    const listeners = new Map();
    const container = {
        ownerDocument: { defaultView: window, createElement: element }, clientWidth: 200, clientHeight: 100, clientLeft: 1, clientTop: 1,
        children: [], setAttribute() {}, replaceChildren(...children) { this.children = children; },
        getBoundingClientRect: () => ({ left: 10, top: 20 }),
        addEventListener: (type, listener) => listeners.set(type, listener), removeEventListener: type => listeners.delete(type)
    };
    return { calls, container, listeners, nextFrame, frames };
}

test("la miniatura se pinta una vez, sigue la vista sin repintarse y sólo relee colores al actualizar", t => {
    const { calls, container, listeners, nextFrame, frames } = minimapFixture(t);
    let stroke = "rgb(1, 2, 3)";
    const snapshot = { pan: { x: 0, y: 0 }, sizes: { width: 400, height: 200, realZoom: 1, viewBox: { x: 0, y: 0, width: 2000, height: 1000 } } };
    let move;
    const points = [];
    const view = createDiagramView({
        viewport: {
            getSnapshot: () => snapshot, panToPoint: point => points.push(point),
            subscribe(listener) { move = listener; listener(snapshot); return () => { move = null; }; }
        },
        getShapes: () => [{ kind: "edge", id: "E1", name: "path", attributes: { d: "M0 0L9 9" }, x: 0, y: 0 }],
        readStyles: looks => looks.map(() => ({ fill: "none", fillOpacity: "1", stroke, strokeOpacity: "1", strokeWidth: "2px" }))
    });
    const minimap = createDiagramMinimap({ container, view });
    const painted = () => calls.filter(([name]) => name === "stroke");
    // Al montarla coinciden varios motivos para pintarla.
    minimap.update();
    minimap.refresh();
    nextFrame();
    assert.equal(painted().length, 1);
    // A escala 0,1 una línea de 2 px mediría 0,2: se conserva visible.
    assert.equal(painted()[0][3], 7.5);
    const [canvas, indicator] = container.children;
    assert.deepEqual([canvas.width, canvas.height], [400, 200], "Nítida en pantallas de densidad 2");
    assert.equal(indicator.style.width, "40px");
    move({ ...snapshot, pan: { x: -500, y: 0 } });
    assert.equal(indicator.style.left, "50px");
    assert.equal(painted().length, 1);
    stroke = "rgb(9, 9, 9)";
    minimap.refresh();
    nextFrame();
    assert.equal(painted()[1][2], "rgb(9, 9, 9)");
    assert.equal(painted()[1][1], painted()[0][1], "La geometría se reutiliza");
    minimap.refresh();
    // El borde del recuadro no cuenta.
    listeners.get("click")({ clientX: 111, clientY: 71 });
    assert.deepEqual(points, [{ x: 1000, y: 500 }]);
    minimap.dispose();
    assert.equal(move, null);
    assert.equal(listeners.size, 0);
    assert.deepEqual(container.children, []);
    const total = painted().length;
    nextFrame();
    assert.equal(painted().length, total, "Cerrada no pinta lo que tenía pendiente");
    assert.equal(frames.length, 0);
});

test("la miniatura pinta por aspecto, también lo que no está montado", t => {
    const { calls, container, nextFrame } = minimapFixture(t);
    const snapshot = { pan: { x: 0, y: 0 }, sizes: { width: 400, height: 200, realZoom: 1, viewBox: { x: 0, y: 0, width: 200, height: 100 } } };
    const rect = (id, x, y, width) => ({ kind: "node", id, type: "process", name: "rect", attributes: { width, height: 20, rx: 0 }, x, y });
    let pieces = [
        { kind: "frame", name: "rect", attributes: { x: 0, y: 0, width: 200, height: 100 }, x: 0, y: 0 },
        rect("N1", 10, 10, 40), { kind: "edge", id: "E1", name: "path", attributes: { d: "M1 1L2 2" }, x: 0, y: 0 },
        { kind: "edge", id: "E2", name: "path", attributes: { d: "M3 3L4 4" }, x: 0, y: 0 }, rect("N2", 10, 50, 60),
        { kind: "node", id: "N3", type: "decision", name: "polygon", attributes: { points: "5,0 10,5 5,10 0,5" }, x: 100, y: 0 },
        { kind: "node", id: "N4", type: "merge", name: "circle", attributes: { cx: 4, cy: 4, r: 4 }, x: 50, y: 60 },
        { kind: "node", id: "N5", type: "call", name: "path", attributes: { d: "M8 0V9" }, x: 7, y: 6 }
    ];
    const view = createDiagramView({
        hasNode: id => /^N[1-5]$/u.test(id), hasEdge: () => true,
        viewport: { getSnapshot: () => snapshot, panToPoint() {}, subscribe(listener) { listener(snapshot); return () => {}; } },
        getShapes: () => pieces,
        readStyles: layers => layers.map(({ kind, type, look }) =>
            ({ fill: kind === "edge" ? "none" : `${type ?? kind}`, fillOpacity: "1", stroke: look || kind, strokeOpacity: "1", strokeWidth: "2px" }))
    });
    const minimap = createDiagramMinimap({ container, view });
    function paint(change) {
        calls.length = 0;
        minimap[change]();
        nextFrame();
        return calls.filter(([name]) => name === "stroke").map(([, path, stroke]) => [stroke, path.parts]);
    }
    const first = paint("update");
    // Un trazo por aspecto, de atrás hacia delante, con cada pieza en su sitio.
    assert.deepEqual(first.map(([stroke]) => stroke), ["frame", "edge", "node", "node", "node", "node"]);
    assert.deepEqual(first[1][1], ["M1 1L2 2M3 3L4 4"]);
    assert.deepEqual(first[2][1], [["roundRect", 10, 10, 40, 20, 0], ["roundRect", 10, 50, 60, 20, 0]]);
    assert.deepEqual(first[3][1], [["moveTo", 105, 0], ["lineTo", 110, 5], ["lineTo", 105, 10], ["lineTo", 100, 5], ["closePath"]]);
    assert.deepEqual(first[4][1][1].slice(0, 4), ["arc", 54, 64, 4]);
    // Los estados se repiten encima, sin rehacer lo demás.
    const states = presentDiagramStates(view);
    states.updateNodes({ search: null }, new Map([["N2", { search: "match" }]]));
    states.updateEdges({ visited: false }, new Map([["E2", { visited: true }]]));
    const marked = paint("refresh");
    assert.deepEqual(marked.map(([stroke]) => stroke), ["frame", "edge", "execution-visited", "node", "node", "node", "node", "search-match"]);
    assert.deepEqual([marked[2][1], marked.at(-1)[1]], [["M3 3L4 4"], [["roundRect", 10, 50, 60, 20, 0]]]);
    assert.equal(marked[3][1], first[2][1], "La geometría en reposo se reutiliza");
    pieces = [rect("N1", 0, 0, 5)];
    assert.deepEqual(paint("refresh").length, 8, "Sin otra geometría hasta que se pide");
    assert.deepEqual(paint("update"), [["node", [["roundRect", 0, 0, 5, 20, 0]]]]);
    minimap.dispose();
});

test("sincroniza el viewport redimensionado antes de ajustar el nodo activo", () => {
    const panZoom = new FakePanZoom();

    panZoom.width = 320;
    panZoom.height = 240;
    panZoom.resizeEffect = () => {
        panZoom.width = 1000;
        panZoom.height = 800;
    };

    const controller =
        new DiagramViewportController(panZoom, {}, () => []);
    const focused = controller.focusNode(box(100, 50, 100, 50));

    assert.equal(focused, true);
    assert.equal(panZoom.resizeCount, 1);
    assert.deepEqual(
        panZoom.panCalls.at(-1),
        {
            x: -125,
            y: 87.5
        }
    );

    controller.dispose();
});

function node(id, label) {
    return {
        id,
        type: "process",
        label
    };
}

class FakePanZoom {
    constructor() {
        this.zoomLevel = 1;
        this.fitted = 2; // píxeles por unidad con el dibujo completo ajustado
        this.realZoom = 2;
        this.width = 800;
        this.height = 600;
        this.panValue = { x: 0, y: 0 };
        this.resizeCount = 0;
        this.fitCount = 0;
        this.centerCount = 0;
        this.destroyCount = 0;
        this.zoomCalls = [];
        this.panCalls = [];
    }

    getSizes() {
        return {
            width: this.width,
            height: this.height,
            realZoom: this.realZoom,
            viewBox: {
                x: 0,
                y: 0,
                width: 1000,
                height: 800
            }
        };
    }

    getPan() {
        return { ...this.panValue };
    }

    getZoom() {
        return this.zoomLevel;
    }

    resize() {
        this.resizeCount += 1;
        this.resizeEffect?.();
    }

    setMaxZoom(value) {
        this.maximum = value;
    }

    fit() {
        this.fitCount += 1;
    }

    center() {
        this.centerCount += 1;
    }

    zoom(value) {
        this.zoomLevel = value;
        this.realZoom = Math.min(value, this.maximum ?? 24) * this.fitted;
        this.zoomCalls.push(value);
    }

    pan(value) {
        this.panValue = { ...value };
        this.panCalls.push(value);
    }

    destroy() {
        this.destroyCount += 1;
    }
}
