import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DiagramService } from "../frontend/src/services/DiagramService.js";
import { focusDiagram } from "../frontend/src/navigation/DiagramNavigation.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { createDiagramLabelMeasurer } from "../frontend/src/scene/DiagramLabelMetrics.js";
import { createDiagramFigureGeometry } from "../frontend/src/scene/DiagramFigureGeometry.js";
import { createDiagramPorts } from "../frontend/src/scene/DiagramPorts.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";

const measure = createDiagramLabelMeasurer({
    font: { fontFamily: "monospace", fontWeight: "400", fontSize: 14, lineHeight: 21 },
    measureText: text => ({ width: text.length * 8 })
});
const project = source => new DiagramService().buildFromSource(source).value.diagram;

function prepare(scene) {
    const figures = createDiagramFigureGeometry(scene, measure(scene));
    const ports = createDiagramPorts(scene, figures);
    const port = (edge, end) => ports.byId[ports.byEdgeId[edge.id][end]];
    return { figures, ports, source: edge => port(edge, "source"), target: edge => port(edge, "target") };
}

test("flujo simple: un puerto por extremo, con direcciones opuestas y sin puertos ficticios", () => {
    for (const direction of ["TB", "LR"]) {
        const scene = createDiagramScene(project(""), { direction });
        const { figures, ports, source, target } = prepare(scene);
        const [edge] = scene.groups[0].edges;
        const start = source(edge), end = target(edge);
        assert.deepEqual(ports.byNodeId[edge.source], [start.id]);
        assert.deepEqual(ports.byNodeId[edge.target], [end.id]);
        assert.deepEqual([start.side, end.side], direction === "TB" ? ["south", "north"] : ["east", "west"]);
        const axis = direction === "TB" ? "y" : "x";
        assert.equal(start[axis], direction === "TB" ? figures.byId[start.nodeId].height : figures.byId[start.nodeId].width);
        assert.equal(end[axis], 0);
        assert.equal(start.normal[axis], 1);
        assert.equal(end.normal[axis], -1);
    }
});

test("si / sino si sin alternativa: separar Sí y No por estructura y distribuir la unión", () => {
    const model = project("si x\n    a = 1\nsino si t\n    b = 2");
    for (const direction of ["TB", "LR"]) {
        const scene = structuredClone(createDiagramScene(model, { direction }));
        const [{ nodes, edges }] = scene.groups;
        const axis = direction === "TB" ? "x" : "y";
        const initial = prepare(scene);
        for (const edge of edges) { edge.label = null; }
        const { source, target, ports } = prepare(scene);
        assert.deepEqual(ports, initial.ports);
        for (const node of nodes.filter(n => n.type === "decision")) {
            const outgoing = edges.filter(e => e.source === node.id);
            const yes = source(outgoing.find(e => ["then", "else-if"].includes(e.identity.insertion?.branch)));
            const no = source(outgoing.find(e => e.identity.relation === "branch-chain" || e.identity.insertion?.branch === "else"));
            assert.equal(yes.role, "yes");
            assert.equal(no.role, "no");
            assert.ok(yes[axis] < no[axis]);
        }
        const merge = nodes.find(n => n.type === "merge");
        const incoming = edges.filter(e => e.target === merge.id).map(target);
        assert.equal(incoming.length, 3);
        assert.ok(incoming.every(p => p.role === "join"));
        assert.equal(new Set(incoming.map(p => p[axis])).size, 3);
    }
});

test("la salida de un ciclo interior vuelve al exterior; un ciclo consecutivo recibe entrada normal", () => {
    const model = project("para i = 1 hasta 5\n    mientras x\n        x = FALSO\nmientras t\n    t = FALSO");
    for (const direction of ["TB", "LR"]) {
        const scene = createDiagramScene(model, { direction });
        const { source, target } = prepare(scene);
        const edges = scene.groups[0].edges;
        const exits = edges.filter(e => e.identity.relation === "loop-exit");
        const backs = edges.filter(e => e.identity.relation === "loop-back");
        const lateral = direction === "TB" ? "east" : "south";
        assert.equal(backs.length, 2);
        assert.equal(exits.length, 3);
        for (const edge of backs) {
            assert.equal(source(edge).side, lateral);
            assert.equal(target(edge).side, lateral);
        }
        const preparation = scene.groups[0].nodes.find(n => n.type === "preparation");
        for (const edge of exits) {
            assert.equal(source(edge).role, "no");
            assert.equal(target(edge).role, edge.target === preparation.id ? "back" : "entry");
        }
        assert.equal(target(exits.find(e => e.target === preparation.id)).side, lateral);
    }
});

test("regreso: el Sí del ciclo abre hacia el canal lateral y el No sigue recto sin depender del texto", () => {
    const model = project("para i = 1 hasta 5\n    mientras a\n        escribir i");
    for (const direction of ["TB", "LR"]) {
        const scene = structuredClone(createDiagramScene(model, { direction }));
        const [{ edges, nodes }] = scene.groups;
        const vertical = direction === "TB";
        const cross = vertical ? "x" : "y";
        const breadth = vertical ? "width" : "height";
        const head = nodes.find(n => n.type === "preparation");
        edges.reverse();
        for (const edge of edges) { edge.label = null; }
        const { source, target, figures } = prepare(scene);
        for (const node of nodes.filter(n => ["loop-decision", "for-preparation"].includes(n.identity.role))) {
            const outgoing = edges.filter(e => e.source === node.id);
            const yes = outgoing.find(e => e.identity.relation === "loop-entry");
            const no = outgoing.find(e => e.identity.relation === "loop-exit");
            assert.ok(source(yes)[cross] > source(no)[cross]);
            assert.equal(source(no)[cross], figures.byId[node.id][breadth] / 2);
            assert.equal(target(no).role, no.target === head.id ? "back" : "entry");
        }
    }
});

test("los extremos del bucle propio y las flechas paralelas permanecen separados", () => {
    const scene = structuredClone(createDiagramScene(project("mientras x\n    x = FALSO")));
    // Representar el cuerpo vacío que admite el proyector sin inventar
    // una sentencia en CLRS ni conservar la vuelta de su cuerpo anterior.
    const [group] = scene.groups;
    group.nodes = group.nodes.filter(n => n.type !== "process");
    group.edges = group.edges.filter(e => e.identity.relation !== "loop-back");
    const { edges } = group;
    const loop = edges.find(e => e.identity.relation === "loop-entry");
    loop.target = loop.source;
    Object.assign(loop.identity, { relation: "loop-back", targetNodeId: loop.source });
    const start = edges.find(e => e.source === group.nodes[0].id);
    const copy = structuredClone(start);
    copy.id = copy.identity.modelId = "E99";
    copy.identity.id = "edge:E99";
    edges.push(copy);
    const { source, target } = prepare(scene);
    assert.equal(source(loop).role, "yes");
    assert.equal(target(loop).role, "back");
    assert.notEqual(source(loop).side, target(loop).side);
    for (const endpoint of [source, target]) {
        assert.notEqual(endpoint(copy).id, endpoint(start).id);
        assert.notEqual(endpoint(copy).x, endpoint(start).x);
    }
});

test("los puertos son locales al alcance, clonables y no dependen del estilo de trazado", () => {
    const model = project("DOBLE(a)\n    retornar a + a\n\nPrincipal()\n    DOBLE(3)");
    const scene = createDiagramScene(model);
    const { ports, figures } = prepare(scene);
    assert.deepEqual(ports, structuredClone(ports));
    assert.deepEqual(ports, JSON.parse(JSON.stringify(ports)));
    for (const connectionStyle of ["straight", "orthogonal"]) {
        assert.deepEqual(ports, prepare(createDiagramScene(model, { connectionStyle })).ports);
    }
    for (const group of scene.groups) {
        const isolated = prepare(createDiagramScene(focusDiagram(model, group.id))).ports;
        assert.deepEqual(Object.keys(isolated.byNodeId), group.nodes.map(n => n.id));
        assert.equal(Object.keys(isolated.byId).length, 2 * group.edges.length);
        for (const p of Object.values(isolated.byId)) { assert.deepEqual(p, ports.byId[p.id]); }
    }
    assert.throws(() => createDiagramPorts(scene, { byId: {} }), /Geometría/);
    const invalid = structuredClone(scene);
    invalid.groups[0].edges[0].target = scene.groups[1].nodes[0].id;
    assert.throws(() => createDiagramPorts(invalid, figures), /ámbito/);
});

test("corpus: dos anclajes inmutables por conexión real, conservando cada ID y su sentido", () => {
    const execution = JSON.parse(readFileSync(new URL("./fixtures/diagram-execution-corpus.v1.json", import.meta.url), "utf8"));
    const sources = [...diagramPerformanceCorpus.map(c => c.source), ...execution.cases.map(c => c.source.join("\n"))];
    for (const code of sources) {
        const model = project(code);
        for (const direction of ["TB", "LR"]) {
            const scene = createDiagramScene(model, { direction });
            const { ports } = prepare(scene);
            const { byId, byEdgeId, byNodeId } = ports;
            assert.ok([ports, byId, byEdgeId, byNodeId].every(Object.isFrozen));
            const edges = scene.groups.flatMap(g => g.edges);
            assert.deepEqual(Object.keys(byEdgeId), edges.map(e => e.id));
            assert.equal(Object.keys(byId).length, 2 * edges.length);
            for (const ids of Object.values(byNodeId)) {
                assert.ok(Object.isFrozen(ids));
                assert.equal(new Set(ids.map(id => [byId[id].x, byId[id].y].join(","))).size, ids.length);
            }
            for (const edge of edges) {
                const pair = byEdgeId[edge.id];
                assert.ok(Object.isFrozen(pair));
                for (const end of ["source", "target"]) {
                    const port = byId[pair[end]];
                    assert.ok(Object.isFrozen(port) && Object.isFrozen(port.normal));
                    assert.equal(port.edgeId, edge.id);
                    assert.equal(port.end, end);
                    assert.equal(port.nodeId, edge[end]);
                    assert.ok(byNodeId[port.nodeId].includes(port.id));
                    assert.ok(Number.isFinite(port.x) && Number.isFinite(port.y));
                }
            }
        }
    }
});
