import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { focusDiagram } from "../frontend/src/navigation/DiagramNavigation.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { createElkGraph } from "../frontend/src/layout/ElkGraph.js";
import { createElkLayout } from "../frontend/src/layout/ElkLayout.js";
import { createDiagramLayout } from "../frontend/src/layout/DiagramLayout.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";
import { createReference, prepare, project } from "./fixtures/diagram-layout.js";

const catalog = diagramPerformanceCorpus.find(c => c.id === "catalog").source;

function disjoint(a, b) {
    return a.x + a.width <= b.x || b.x + b.width <= a.x ||
        a.y + a.height <= b.y || b.y + b.height <= a.y;
}

function contains(bounds, rect) {
    return rect.x >= bounds.x - 1e-6 && rect.y >= bounds.y - 1e-6 &&
        rect.x + (rect.width ?? 0) <= bounds.x + bounds.width + 1e-6 &&
        rect.y + (rect.height ?? 0) <= bounds.y + bounds.height + 1e-6;
}

function verify({ scene, figures, ports }, layout) {
    assert.ok(layout.width > 0 && layout.height > 0);
    assert.equal(layout.direction, scene.direction);
    assert.equal(layout.connectionStyle, scene.connectionStyle);
    assert.ok(Object.isFrozen(layout) && Object.isFrozen(layout.groups));
    const ids = items => items.map(item => item.id);
    assert.deepEqual(ids(layout.groups), ids(scene.groups));
    for (const [i, group] of layout.groups.entries()) {
        assert.ok(group.x + group.width <= layout.width && group.y + group.height <= layout.height);
        for (let j = 0; j < i; j++) { assert.ok(disjoint(layout.groups[j], group)); }
        const scope = scene.groups[i];
        assert.equal(group.kind, scope.kind);
        assert.ok(Object.isFrozen(group.contentBox) && contains(group, group.contentBox));
        if (group.titleBox) {
            assert.ok(Object.isFrozen(group.titleBox) && contains(group, group.titleBox));
            assert.ok(disjoint(group.titleBox, group.contentBox));
        }
        assert.equal(group.titleBox?.id, scope.title?.id);
        assert.deepEqual(ids(group.nodes), ids(scope.nodes));
        assert.deepEqual(ids(group.edges), ids(scope.edges));
        const nodes = new Map(group.nodes.map(n => [n.id, n]));
        for (const [j, node] of group.nodes.entries()) {
            assert.ok(contains(group.contentBox, node));
            const figure = figures.byId[node.id];
            assert.equal(node.width, figure.width);
            assert.equal(node.height, figure.height);
            if (group.titleBox) { assert.ok(disjoint(node, group.titleBox)); }
            for (let k = 0; k < j; k++) { assert.ok(disjoint(node, group.nodes[k])); }
        }
        for (const [j, edge] of group.edges.entries()) {
            assert.ok(edge.points.every(point => contains(group.contentBox, point)));
            if (edge.labelBox) { assert.ok(contains(group.contentBox, edge.labelBox)); }
            const original = scope.edges[j];
            assert.equal(edge.labelBox?.id, original.label?.id);
            assert.ok(Object.isFrozen(edge.points) && edge.points.length >= 2);
            for (const [end, point] of [["source", edge.points[0]], ["target", edge.points.at(-1)]]) {
                const node = nodes.get(original[end]);
                const port = ports.byId[ports.byEdgeId[edge.id][end]];
                assert.equal(edge[end], node.id);
                assert.equal(edge[end + "Port"], port.id);
                assert.ok(Math.hypot(point.x - node.x - port.x, point.y - node.y - port.y) < 1e-5);
            }
        }
    }
}

test("el grafo desechable sólo contiene identificadores, opciones y medidas", () => {
    const model = project('Privada(n)\n    si n > 0\n        escribir "DATO_PRIVADO"\n    retornar n');
    const input = prepare(createDiagramScene(model));
    const [scope] = input.scene.groups;
    const graph = createElkGraph(input, scope);
    assert.doesNotMatch(JSON.stringify(graph), /Privada|DATO_PRIVADO|identity|location|editor|<svg|Sí/u);
    assert.equal(graph.layoutOptions["elk.algorithm"], "layered");
    assert.equal(graph.layoutOptions["elk.direction"], "DOWN");
    assert.ok(graph.children.every(n => n.layoutOptions["elk.portConstraints"] === "FIXED_POS"));
    assert.ok(graph.children.flatMap(n => n.ports).some(p => Number(p.layoutOptions["elk.port.borderOffset"]) < 0));
    graph.children[0].width = -1;
    assert.ok(input.figures.byId[graph.children[0].id].width > 0);
});

test("el No ausente conserva su inserción, aunque cambien los rótulos y el orden de las salidas", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const scene = structuredClone(createDiagramScene(project("si a\n    x = 1\nescribir x")));
    const [group] = scene.groups;
    const yes = group.edges.find(e => e.identity.relation === "branch" && e.identity.insertion.branch === "then");
    const no = group.edges.find(e => e.identity.insertion?.branch === "else");
    const join = group.nodes.find(n => n.type === "merge");
    yes.label.text = no.label.text = "Alternativa";
    group.edges.splice(group.edges.indexOf(no), 1);
    group.edges.unshift(no);
    const snapshot = structuredClone(scene);
    const input = prepare(scene);
    const layout = await engine.layout(input);
    verifyStructured(input, layout);
    assert.deepEqual(scene, snapshot);
    const route = layout.groups[0].edges.find(e => e.id === no.id);
    assert.equal(route.target, join.id);
    assert.equal(no.identity.insertion.position, "end");
    assert.equal(input.ports.byId[route.sourcePort].role, "no");
    assert.equal(input.ports.byId[route.targetPort].role, "join");
    assert.equal(route.labelBox.id, no.label.id);
    const other = layout.groups[0].edges.find(e => e.target === join.id && e.id !== route.id);
    assert.ok(other.points.at(-1).x < route.points.at(-1).x, "El No llega por la derecha");
});

test("las restricciones de capas se seleccionan por ámbito y no se imponen a un ciclo", () => {
    const model = project(diagramPerformanceCorpus.find(c => c.id === "calculator").source);
    const input = prepare(createDiagramScene(model));
    const options = id => createElkGraph(input, input.scene.groups.find(g => g.id === id)).layoutOptions;
    assert.equal(options("function_CALCULAR")["elk.layered.layering.strategy"], "LONGEST_PATH_SOURCE");
    assert.equal(options("function_PRINCIPAL")["elk.layered.layering.strategy"], undefined);
    assert.equal(options("function_PRINCIPAL")["elk.layered.cycleBreaking.strategy"], "MODEL_ORDER");
});

function verifyReturn({ points, id }, to, across, depth, breadth) {
    // Un único tramo exterior retrocede; la llegada es lateral, desde fuera.
    const outer = Math.max(...points.map(p => p[across]));
    const finish = points.at(-1);
    assert.ok(outer > to[across] + to[breadth], "Canal exterior de " + id);
    assert.ok(points.at(-2)[across] > finish[across]);
    assert.equal(points.at(-2)[depth], finish[depth]);
    const channel = points.filter(p => p[across] === outer);
    assert.ok(channel[0][depth] > channel.at(-1)[depth]);
    assert.ok(channel.every((p, i) => !i || p[depth] <= channel[i - 1][depth]));
}

function verifyStructured(input, layout) {
    verify(input, layout);
    const { scene, ports } = input;
    const [across, depth, breadth, length] = scene.direction === "TB"
        ? ["x", "y", "width", "height"] : ["y", "x", "height", "width"];
    const axis = box => box[across] + box[breadth] / 2;

    for (const [index, group] of layout.groups.entries()) {
        const scope = scene.groups[index];
        const figures = new Map(group.nodes.map(box => [box.id, box]));
        const labels = group.edges.map(edge => edge.labelBox).filter(Boolean);
        for (const label of labels) {
            assert.ok(group.nodes.every(node => disjoint(node, label)));
            assert.ok(labels.every(other => other === label || disjoint(other, label)));
        }
        for (const [i, edge] of group.edges.entries()) {
            const { points, labelBox } = edge;
            const from = figures.get(edge.source), to = figures.get(edge.target);
            const { relation } = scope.edges[i].identity;
            const back = ports.byId[edge.targetPort].role === "back";
            const loop = ["loop-back", "loop-entry", "loop-exit"].includes(relation);
            const stride = scene.connectionStyle === "curved" ? 3 : 1;
            if (back) { verifyReturn(edge, to, across, depth, breadth); }
            else { assert.ok(from[depth] + from[length] < to[depth], "Avance de " + edge.id); }
            if (["sequence", "entry", "exit"].includes(relation)) {
                assert.ok(Math.abs(axis(from) - axis(to)) < 1e-6, "Eje de " + edge.id);
                assert.ok(points.every(p => Math.abs(p[across] - axis(from)) < 1e-6));
            }
            if (labelBox) {
                const yes = ports.byId[edge.sourcePort].role === "yes";
                const yesSide = loop ? 1 : -1;
                const side = yes ? yesSide : -yesSide;
                assert.ok((axis(labelBox) - axis(from)) * side > 0);
                assert.ok(labelBox[depth] > from[depth] + from[length]);
                if (!back) { assert.ok(labelBox[depth] + labelBox[length] < to[depth]); }
                if (ports.byId[edge.targetPort].role === "entry") {
                    if (loop && !yes) { assert.ok(Math.abs(axis(to) - axis(from)) < 1e-6); }
                    else { assert.ok((axis(to) - axis(from)) * side > 0); }
                }
            }
            assert.equal((points.length - 1) % stride, 0);
            for (let j = 1; j < points.length; j++) {
                const a = points[j - 1], b = points[j];
                if (!back) { assert.ok(b[depth] >= a[depth]); }
                if (scene.connectionStyle === "orthogonal") {
                    assert.ok(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < 1e-7, edge.id);
                }
            }
            // La envolvente de cada tramo incluye también sus controles Bézier.
            for (let j = 0; j < points.length - 1; j += stride) {
                const last = points[j + stride];
                const x = Math.min(points[j].x, last.x), y = Math.min(points[j].y, last.y);
                const area = { x, y, width: Math.abs(last.x - points[j].x), height: Math.abs(last.y - points[j].y) };
                assert.ok(labels.every(label => disjoint(area, label)), "Rótulo invadido por " + edge.id);
                for (const node of group.nodes) {
                    if (node === from || node === to) { continue; }
                    assert.ok(disjoint(area, node), edge.id + " atraviesa " + node.id);
                }
            }
        }
    }
}

test("flujo vacío, lineal y condicional: ejes, carriles y rutas libres en seis configuraciones", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const sources = [
        "",
        'nombre = NULO\nleer nombre\nSaludar(nombre)\nescribir "Hola ", nombre',
        "si a\n    x = 1\nescribir x",
        "si a\n    x = 1\nsino si b\n    x = 2\nsino si c\n    x = 3\nescribir x",
        'si a\n    si b\n        escribir "Texto mucho más ancho que sus vecinos"\n    sino\n        x = 2\nsino\n    x = 3\nescribir x',
        "si a\n    x = 1\nsino si b\n    si c\n        x = 2\nsino\n    x = 3\nsi x\n    escribir 1",
        "Prueba(n)\n    si n < 1\n        escribir n\n        escribir 1\n        retornar 1\n    sino\n        n = 0\n    retornar n",
        "Prueba(n)\n    si n < 1\n        retornar 0\n    retornar n",
        diagramPerformanceCorpus.find(c => c.id === "nested-12").source
    ];
    for (const source of sources) {
        const model = project(source);
        for (const direction of ["TB", "LR"]) {
            for (const connectionStyle of ["straight", "curved", "orthogonal"]) {
                const input = prepare(createDiagramScene(model, { direction, connectionStyle }));
                const layout = await engine.layout(input);
                verifyStructured(input, layout);
                for (const [i, scope] of input.scene.groups.entries()) {
                    const boxes = layout.groups[i].nodes;
                    const axis = box => direction === "TB" ? box.x + box.width / 2 : box.y + box.height / 2;
                    for (const [j, node] of scope.nodes.entries()) {
                        if (node.type !== "merge") { continue; }
                        const opening = scope.nodes.findIndex(n => n.type === "decision" &&
                            n.identity.containerId === node.identity.containerId &&
                            n.identity.statementIndex === node.identity.statementIndex);
                        assert.ok(opening >= 0);
                        assert.ok(Math.abs(axis(boxes[j]) - axis(boxes[opening])) < 1e-6);
                        for (const child of boxes.slice(opening + 1, j)) {
                            assert.ok(direction === "TB" ? child.y + child.height < boxes[j].y :
                                child.x + child.width < boxes[j].x, "La unión debe seguir a ambas ramas");
                        }
                    }
                }
            }
        }
    }
});

test("calculadora: las ocho salidas explícitas no inventan una unión ni una continuación", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const model = project(diagramPerformanceCorpus.find(c => c.id === "calculator").source);
    const focused = focusDiagram(model, "function_CALCULAR");
    for (const direction of ["TB", "LR"]) {
        const input = prepare(createDiagramScene(focused, { direction }));
        const [group] = input.scene.groups;
        const returns = group.nodes.filter(node => node.identity.role === "explicit-return");
        assert.equal(returns.length, 8);
        assert.ok(!group.nodes.some(node => node.type === "merge"));
        const layout = await engine.layout(input);
        verifyStructured(input, layout);
        for (const node of returns) {
            assert.ok(!layout.groups[0].edges.some(edge => edge.source === node.id));
        }
    }
});

test("anidados: el No interior rodea el cuerpo y el No exterior avanza al ciclo consecutivo", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const model = project("para i = 1 hasta 10 paso 2\n    mientras n > 0\n        n = n - 1\nmientras t\n    t = FALSO");
    for (const direction of ["TB", "LR"]) {
        const scene = createDiagramScene(model, { direction, connectionStyle: "orthogonal" });
        const input = prepare(scene);
        const [group] = (await engine.layout(input)).groups;
        const [start, prep, outer, inner, body, next] = group.nodes;
        const [depth, across, length, breadth] = direction === "TB"
            ? ["y", "x", "height", "width"] : ["x", "y", "width", "height"];
        assert.equal(start[depth], 20, "Sin capas de retorno antes de Inicio");
        const link = (a, b) => group.edges.find(e => e.source === a.id && e.target === b.id);
        const innerBack = link(body, inner);
        const outerBack = link(inner, prep);
        const exit = link(outer, next);
        const extent = edge => Math.max(...edge.points.map(p => p[across]));
        assert.ok(extent(outerBack) > extent(innerBack));
        assert.ok(extent(innerBack) > body[across] + body[breadth]);
        assert.ok(Math.max(...outerBack.points.map(p => p[depth])) > body[depth] + body[length]);
        assert.equal(input.ports.byId[outerBack.sourcePort].role, "no");
        assert.equal(input.ports.byId[outerBack.targetPort].role, "back");
        assert.equal(input.ports.byId[exit.sourcePort].role, "no");
        assert.equal(input.ports.byId[exit.targetPort].role, "entry");
        assert.ok(exit.points.every(p => Math.abs(p[across] - exit.points[0][across]) < 1e-7));
    }
});

test("retorno temprano: sólo un cuerpo con continuación necesita conexión de regreso", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const source = "Elegir(n)\n    mientras n > 0\n        si n == 1\n            retornar n\n" +
        "        sino\n            retornar 2\n    retornar 0";
    const input = prepare(createDiagramScene(project(source)));
    const before = structuredClone(input.scene);
    const [scope] = input.scene.groups;
    const [group] = (await engine.layout(input)).groups;
    const head = scope.nodes.find(n => n.identity.role === "loop-decision");
    const terminals = scope.nodes.filter(n => n.identity.role === "explicit-return");
    assert.equal(terminals.length, 3);
    assert.ok(!group.edges.some(e => input.ports.byId[e.targetPort].role === "back"));
    assert.ok(terminals.every(n => !group.edges.some(e => e.source === n.id)));
    const exit = group.edges.find(e => e.source === head.id && input.ports.byId[e.sourcePort].role === "no");
    assert.equal(exit.target, terminals.at(-1).id);
    assert.deepEqual(input.scene, before);
});

const cycleSources = [
    "mientras a\n    a = a + 1\nescribir a",
    "para i = 1 hasta 10 paso 2\n    mientras n > 0\n        n = n - 1\nmientras t\n    t = FALSO",
    "F(n)\n    mientras n\n        retornar n\n    retornar 0",
    "si x\n    para i = 3 bajahasta 0\n        escribir i\nsino\n    mientras a\n        a = FALSO\nescribir 1",
    "mientras a\n    si b\n        x = 1\n    sino\n        x = 2",
    "F(n)\n    mientras n > 0\n        si n == 2\n            retornar 1\n        sino\n            retornar 2\n    retornar 0",
    "F(n)\n    para i = 1 hasta n\n        escribir i",
    "para i = 1 hasta 5 paso 2\n    escribir i\npara j = 5 bajahasta 1 paso 2\n    escribir j",
    "mientras a\n    mientras b\n        para i = 1 hasta 10\n            mientras c\n                escribir i\nescribir 1",
    "si n > 0\n    mientras a\n        si b\n            x = 1\n        sino\n            x = 2\nsino si t\n    para j = 1 hasta 10\n        escribir j\nescribir x",
    "mientras a\n    mientras b\n        b = FALSO\n    escribir a\n    para j = 1 hasta 4\n        escribir j\nescribir 0",
    "Prueba(n)\n    para i = 1 hasta n\n        si i == 1\n            retornar i\n        escribir i\n    retornar n",
    "mientras FALSO\n    escribir 1\npara i = 5 hasta 0\n    escribir i",
    "mientras x\n    mientras a\n        a = FALSO\n    mientras b\n        b = FALSO\n    x = FALSO",
    catalog,
    diagramPerformanceCorpus.find(c => c.id === "calculator").source
];

test("ciclos: entrada y No, cuerpo, regreso lateral y rótulos en las seis configuraciones", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    for (const source of cycleSources) {
        const model = project(source);
        for (const direction of ["TB", "LR"]) {
            for (const connectionStyle of ["straight", "curved", "orthogonal"]) {
                const input = prepare(createDiagramScene(model, { direction, connectionStyle }));
                const layout = await engine.layout(input);
                try {
                    verifyStructured(input, layout);
                } catch (error) {
                    throw new Error([source, direction, connectionStyle].join(" / "), { cause: error });
                }
            }
        }
    }
});

const procedures = `contador = 0

Mostrar(dato)
    escribir dato

Repetir(n)
    si n > 0
        Mostrar(n)
        Repetir(n - 1)

Doble(n)
    retornar n + n

Principal()
    Mostrar(1)
    Mostrar(2)
    Repetir(2)
    escribir Doble(5)`;

// Todas las coordenadas, incluidos controles y rótulos, deben diferir
// únicamente en la posición del marco, también al aislar un subproceso.
function assertSameGeometry(whole, isolated) {
    assert.equal(isolated.x, 0);
    assert.equal(isolated.y, 0);
    const local = structuredClone(whole);
    function shift(point) {
        point.x -= whole.x;
        point.y -= whole.y;
    }
    shift(local);
    shift(local.contentBox);
    if (local.titleBox) { shift(local.titleBox); }
    local.nodes.forEach(shift);
    for (const edge of local.edges) {
        if (edge.labelBox) { shift(edge.labelBox); }
        edge.points.forEach(shift);
    }
    const rounded = value => JSON.stringify(value, (key, v) => typeof v === "number" ? +v.toFixed(6) : v);
    assert.equal(rounded(local), rounded(isolated));
}

test("ámbitos: la vista aislada sólo traslada su marco y no distribuye al invocado", async t => {
    let calls = 0;
    const engine = createElkLayout({ load: async () => () => {
        const elk = createReference();
        return { dispose() {}, layout(graph) { calls++; return elk.layout(graph); } };
    } });
    t.after(() => engine.dispose());
    const model = project(procedures);
    for (const direction of ["TB", "LR"]) {
        for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
            const options = { direction, connectionStyle };
            const input = prepare(createDiagramScene(model, options));
            const all = await engine.layout(input);
            verify(input, all);
            for (const frame of all.groups) {
                const before = calls;
                const visible = focusDiagram(model, frame.id);
                const single = prepare(createDiagramScene(visible, options));
                const isolated = await engine.layout(single);
                assert.equal(calls, before + 1);
                assert.equal(isolated.groups.length, 1);
                verify(single, isolated);
                assertSameGeometry(frame, isolated.groups[0]);
            }
        }
    }
});

test("ámbitos: firma, llamada global de sólo lectura, recursión y retornos no crean enlaces externos", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const scene = createDiagramScene(project(procedures));
    const snapshot = structuredClone(scene);
    const input = prepare(scene);
    const result = await engine.layout(input);
    verify(input, result);
    assert.deepEqual(scene, snapshot);
    const [show, repeat, double, principal, global] = scene.groups;
    assert.equal(show.nodes[0].label.text, "Mostrar(dato)");
    assert.equal(show.nodes.at(-1).identity.role, "function-end");
    assert.equal(double.nodes.at(-1).identity.role, "explicit-return");
    assert.equal(principal.nodes[0].identity.role, "function-start");
    assert.equal(principal.nodes[0].identity.editable, true);
    const targets = group => group.nodes.filter(n => n.type === "call").map(n => n.reference.subgraphId);
    assert.deepEqual(targets(repeat), [show.id, repeat.id]);
    assert.deepEqual(targets(principal), [show.id, show.id, repeat.id]);
    assert.deepEqual(targets(global), [principal.id]);
    const entry = global.nodes.find(node => node.type === "call");
    assert.ok(entry.synthetic && entry.identity.readOnly && !entry.identity.deletable);
    assert.notEqual(entry.id, principal.nodes[0].id);
    for (const frame of result.groups) {
        const ids = new Set(frame.nodes.map(node => node.id));
        assert.ok(frame.edges.every(e => ids.has(e.source) && ids.has(e.target)));
    }
});

test("ámbitos: 20 funciones, Principal y global se compactan en orden sin solapar marcos", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const model = project(diagramPerformanceCorpus.find(c => c.id === "functions-20").source);
    for (const direction of ["TB", "LR"]) {
        const input = prepare(createDiagramScene(model, { direction }));
        const result = await engine.layout(input);
        verify(input, result);
        assert.equal(result.groups.length, 22);
        assert.deepEqual(result, await engine.layout(input));
        assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
        const [across, along, breadth, length] = direction === "TB"
            ? ["x", "y", "width", "height"] : ["y", "x", "height", "width"];
        const strip = result.groups.reduce((sum, g) => sum + g[breadth] + 40, -40);
        const depth = Math.max(...result.groups.map(g => g[length]));
        assert.ok(result[breadth] < strip);
        assert.ok(result.width * result.height < strip * depth);
        assert.ok(Math.max(result.width, result.height) < Math.max(strip, depth));
        let previous;
        for (const frame of result.groups) {
            if (previous && frame[along] === previous[along]) {
                assert.ok(frame[across] >= previous[across] + previous[breadth] + 40 - 1e-6);
            } else {
                assert.equal(frame[across], 0);
                if (previous) { assert.ok(frame[along] > previous[along]); }
            }
            previous = frame;
        }
    }
});

test("ámbitos: título ancho y firma multilínea no recortan el cuerpo ni se confunden con Inicio", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const plain = prepare(createDiagramScene(project("")));
    const simple = await engine.layout(plain);
    verify(plain, simple);
    const [main] = simple.groups;
    assert.equal(main.kind, "main");
    assert.equal(main.titleBox, null);
    assert.deepEqual(main.contentBox, { x: 0, y: 0, width: simple.width, height: simple.height });

    const params = Array.from({ length: 28 }, (_, i) => "valor" + i).join(", ");
    const scene = structuredClone(createDiagramScene(project("Sumar(" + params + ")\n    retornar valor0")));
    const [fn, global] = scene.groups;
    global.title.text = "Flujo global con un título largo ".repeat(5);
    const input = prepare(scene);
    const result = await engine.layout(input);
    verify(input, result);
    assert.ok(input.measurements.byId[fn.nodes[0].label.id].lines.length > 1);
    const frame = result.groups[1];
    assert.ok(input.measurements.byId[global.title.id].lines.length > 1);
    assert.ok(frame.titleBox.width > frame.contentBox.width);
    const center = rect => rect.x + rect.width / 2;
    assert.equal(center(frame), center(frame.titleBox));
    assert.equal(center(frame), center(frame.contentBox));
    assert.ok(frame.titleBox.y + frame.titleBox.height < frame.nodes[0].y);
});

test("ámbitos: medidas ausentes o inválidas y resultados de otra función no se publican", async () => {
    const input = prepare(createDiagramScene(project("Doble(n)\n    retornar n + n")));
    const [fn] = input.scene.groups;
    const elk = createReference();
    const results = [];
    for (const group of input.scene.groups) { results.push(await elk.layout(createElkGraph(input, group))); }
    assert.throws(() => createDiagramLayout(input, [...results].reverse()), /identidades de figuras/);
    for (const title of [null, { width: NaN, height: 21 }, { width: 20, height: -1 }]) {
        const byId = { ...input.measurements.byId, [fn.title.id]: title };
        const malformed = { ...input, measurements: { ...input.measurements, byId } };
        assert.throws(() => createDiagramLayout(malformed, results), /título de function_Doble/);
    }
});

test("ELK real conserva las figuras y conexiones de los 33 programas, incluidas las fronteras de Mermaid", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const execution = JSON.parse(readFileSync(new URL("./fixtures/diagram-execution-corpus.v1.json", import.meta.url), "utf8"));
    const sources = [...diagramPerformanceCorpus.map(c => c.source), ...execution.cases.map(c => c.source.join("\n"))];
    for (const source of sources) {
        const input = prepare(createDiagramScene(project(source)));
        verify(input, await engine.layout(input));
    }
});

test("dos orientaciones y tres estilos: distribución reproducible con títulos y rótulos", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const model = project(catalog);
    for (const direction of ["TB", "LR"]) {
        for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
            const input = prepare(createDiagramScene(model, { direction, connectionStyle }));
            const layout = await engine.layout(input);
            verify(input, layout);
            assert.deepEqual(await engine.layout(input), layout);
            assert.deepEqual(JSON.parse(JSON.stringify(layout)), layout);
            assert.doesNotMatch(JSON.stringify(layout), /\$H|layoutOptions|bendPoints|sections|nodeLabels/u);
            const [first, second] = layout.groups[0].nodes;
            assert.ok(direction === "TB" ? first.y < second.y : first.x < second.x);
        }
    }
});

test("ELK distingue dos flechas paralelas y una función aislada no carga las demás", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    const model = project("DOBLE(a)\n    retornar a + a\n\nPrincipal()\n    DOBLE(3)");
    const focused = focusDiagram(model, "function_Principal");
    const scene = structuredClone(createDiagramScene(focused));
    assert.equal(scene.groups.length, 1);
    const [group] = scene.groups;
    const second = structuredClone(group.edges[0]);
    second.id = second.identity.modelId = "E99";
    second.identity.id = "edge:E99";
    group.edges.push(second);
    const input = prepare(scene);
    verify(input, await engine.layout(input));
});

test("cuerpo vacío: el Sí vuelve a la cabecera sin perder la salida No", async t => {
    const engine = createElkLayout({ load: async () => createReference });
    t.after(() => engine.dispose());
    // El proyector admite estos cuerpos aunque el editor exija una instrucción.
    for (const header of ["mientras x", "para i = 1 hasta 3"]) {
        const model = project(header + "\n    escribir 1");
        for (const direction of ["TB", "LR"]) {
            for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
                const scene = structuredClone(createDiagramScene(model, { direction, connectionStyle }));
                const [group] = scene.groups;
                const loop = group.edges.find(e => e.identity.relation === "loop-entry");
                const back = group.edges.find(e => e.identity.relation === "loop-back");
                group.nodes = group.nodes.filter(n => n.id !== loop.target);
                group.edges = group.edges.filter(e => e.source !== loop.target);
                loop.target = back.target;
                Object.assign(loop.identity, { relation: "loop-back", targetNodeId: back.target });
                const input = prepare(scene);
                const layout = await engine.layout(input);
                verifyStructured(input, layout);
                const edge = layout.groups[0].edges.find(e => e.id === loop.id);
                assert.notEqual(edge.sourcePort, edge.targetPort);
                assert.equal(input.ports.byId[edge.sourcePort].role, "yes");
                assert.equal(input.ports.byId[edge.targetPort].role, "back");
                assert.equal(edge.source === edge.target, header.startsWith("mientras"));
                assert.ok(edge.points.length > 2);
            }
        }
    }
});

test("la carga es diferida; un fallo de carga permite reintentar y cerrar no abre otra instancia", async () => {
    let attempts = 0;
    const engine = createElkLayout({
        async load() {
            attempts++;
            if (attempts === 1) { throw new Error("Fallo de carga"); }
            return () => ({ layout: async () => { throw new Error("Fallo de cálculo"); }, dispose() {} });
        }
    });
    const input = prepare(createDiagramScene(project("")));
    assert.equal(attempts, 0);
    await assert.rejects(engine.layout(input), /carga/);
    await assert.rejects(engine.layout(input), /cálculo/);
    await assert.rejects(engine.layout(input), /cálculo/);
    engine.dispose();
    assert.equal(await engine.layout(input), null);
    assert.equal(attempts, 3);
});

test("cancelar o cerrar entre ámbitos interrumpe la cadena sin publicar resultados parciales", async () => {
    const input = prepare(createDiagramScene(project(catalog)));
    for (const cancel of ["abort", "dispose"]) {
        let calls = 0;
        const controller = new AbortController();
        const engine = createElkLayout({
            async load() {
                return () => ({ dispose() {}, async layout() {
                    calls++;
                    if (cancel === "abort") { controller.abort(); }
                    else { engine.dispose(); }
                    return {};
                } });
            }
        });
        assert.equal(await engine.layout(input, controller.signal), null);
        assert.equal(calls, 1);
        engine.dispose();
    }
});

test("un motor no puede perder identidades, invertir extremos, mover puertos ni emitir números no finitos", async t => {
    const input = prepare(createDiagramScene(project("si x\n    escribir 1")));
    const results = [];
    const engine = createElkLayout({
        async load() {
            const elk = createReference();
            return () => ({ dispose() {}, async layout(graph) {
                const result = await elk.layout(graph);
                results.push(result);
                return result;
            } });
        }
    });
    t.after(() => engine.dispose());
    const expected = await engine.layout(input);
    const [raw] = results;
    raw.children.reverse();
    raw.edges.reverse();
    assert.deepEqual(createDiagramLayout(input, results), expected);
    for (const mutate of [
        graph => graph.children.pop(),
        graph => { graph.children[0].id = graph.children[1].id; },
        graph => { graph.children[0].width++; },
        graph => { graph.children[0].x = Infinity; },
        graph => { graph.edges[0].sources[0] = "other"; },
        graph => { graph.edges[0].sections = []; },
        graph => { graph.edges[0].sections[0].incomingShape = "another-port"; },
        graph => { graph.edges[0].sections[0].startPoint.x++; },
        graph => { graph.edges[0].sections[0].bendPoints = [{ x: NaN, y: 0 }]; },
        graph => { graph.edges.find(edge => edge.labels?.length).labels = []; }
    ]) {
        const graph = structuredClone(raw);
        mutate(graph);
        assert.throws(() => createDiagramLayout(input, [graph]), /Distribución de diagrama inválida/);
    }
});
