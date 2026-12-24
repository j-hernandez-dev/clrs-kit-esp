import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDefaultDiagram } from "../src/api/shared/visualization.js";
import { createDiagramModelPacket, restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { DiagramService } from "../frontend/src/services/DiagramService.js";
import { focusDiagram, getDiagramScopes } from "../frontend/src/navigation/DiagramNavigation.js";
import { createDiagramRenderSession } from "../frontend/src/renderer/DiagramRenderJob.js";
import { diagramPerformanceCorpus } from "./fixtures/diagram-performance-corpus.v1.js";

function project(source, options) {
    const result = new DiagramService().buildFromSource(source, options);
    assert.equal(result.ok, true);
    return result.value.diagram;
}

function mutablePacket(model = createDefaultDiagram()) {
    return structuredClone(createDiagramModelPacket(model));
}

test("la escena del documento vacío conserva la inserción entre terminales sin inventar un marco", () => {
    const scene = createDiagramScene(createDefaultDiagram());
    assert.equal(scene.schemaVersion, 1);
    assert.equal(scene.direction, "TB");
    assert.equal(scene.connectionStyle, "curved");
    assert.equal(scene.groups.length, 1);
    const [group] = scene.groups;
    assert.equal(group.id, "__main__");
    assert.equal(group.kind, "main");
    assert.equal(group.title, null);
    assert.deepEqual(group.nodes.map(n => [n.shape, n.label.text, n.identity.role]), [
        ["terminal", "Inicio", "global-start"], ["terminal", "Fin", "global-end"]
    ]);
    const [edge] = group.edges;
    assert.equal(edge.label, null);
    assert.equal(edge.identity.editable, true);
    assert.deepEqual(edge.identity.insertion, {
        scopeId: "__main__", containerId: "__main__/body", branch: "body", index: 0, position: "end"
    });
});

test("corpus de ejecución y rendimiento: correspondencia 1:1, orden, identidades y formas", () => {
    const execution = JSON.parse(readFileSync(new URL("./fixtures/diagram-execution-corpus.v1.json", import.meta.url), "utf8"));
    const sources = [...diagramPerformanceCorpus.map(c => c.source), ...execution.cases.map(c => c.source.join("\n"))];
    const shapes = {};
    const relations = new Set();
    for (const source of sources) {
        const model = project(source);
        const scene = createDiagramScene(model);
        const restored = restoreDiagramModel(mutablePacket(model));
        assert.deepEqual(createDiagramScene(restored), scene);
        const scopes = model.nodes.length ? [model, ...model.subgraphs] : model.subgraphs;
        assert.equal(scene.groups.length, scopes.length);
        const ids = new Set();
        function checkLabel(actual, kind, id, text) {
            if (text == null) { assert.equal(actual, null); return; }
            assert.deepEqual(actual, { id: `label:${kind}:${id}`, kind, text });
            assert.ok(!ids.has(actual.id));
            ids.add(actual.id);
        }
        for (const [i, scope] of scopes.entries()) {
            const group = scene.groups[i];
            assert.equal(group.id, scope.id ?? "__main__");
            checkLabel(group.title, "group", group.id, scope.title);
            assert.equal(group.nodes.length, scope.nodes.length);
            assert.equal(group.edges.length, scope.edges.length);
            for (const [index, node] of scope.nodes.entries()) {
                const graphic = group.nodes[index];
                assert.equal(graphic.type, node.type);
                assert.equal(graphic.id, node.id);
                shapes[node.type] ??= graphic.shape;
                assert.equal(graphic.shape, shapes[node.type]);
                checkLabel(graphic.label, "node", node.id, node.label);
                assert.deepEqual(graphic.identity, node.identity);
                assert.deepEqual(graphic.location, node.location ?? null);
                assert.deepEqual(graphic.reference, node.reference ?? null);
                assert.equal(graphic.synthetic, node.synthetic === true);
            }
            for (const [index, edge] of scope.edges.entries()) {
                const graphic = group.edges[index];
                assert.equal(graphic.id, edge.identity.modelId);
                assert.equal(graphic.source, edge.source);
                assert.equal(graphic.target, edge.target);
                checkLabel(graphic.label, "edge", graphic.id, edge.label);
                assert.deepEqual(graphic.identity, edge.identity);
                relations.add(graphic.identity.relation);
            }
        }
    }
    assert.deepEqual(shapes, {
        start: "terminal", return: "terminal", decision: "diamond", preparation: "hexagon",
        merge: "circle", read: "parallelogram", write: "parallelogram", process: "rect", call: "subroutine"
    });
    for (const relation of ["loop-entry", "loop-back", "loop-exit", "branch-chain"]) {
        assert.ok(relations.has(relation), relation);
    }
});

test("aislar una función conserva la referencia externa, el fin implícito y los IDs originales", () => {
    const model = project("DOBLE(n)\n    retornar n + n\n\nPrincipal()\n    DOBLE(3)");
    const scene = createDiagramScene(model);
    const [double, main, global] = scene.groups;
    assert.deepEqual(scene.groups.map(g => g.kind), ["function", "function", "global"]);
    assert.equal(double.nodes.at(-1).identity.role, "explicit-return");
    assert.equal(main.nodes[0].identity.role, "function-start");
    assert.equal(main.nodes[1].reference.subgraphId, double.id);
    assert.equal(main.nodes.at(-1).identity.materialization.kind, "implicit-return");
    assert.equal(global.nodes[1].identity.readOnly, true);
    for (const scope of getDiagramScopes(model).slice(1)) {
        const visible = createDiagramScene(focusDiagram(model, scope.id));
        assert.deepEqual(visible.groups, scene.groups.filter(g => g.id === scope.id));
    }
});

test("texto literal, origen de una selección y orientación se conservan sin instrucciones de dibujo", () => {
    const model = project('a = VERDAD\nescribir "a  & <b> á", a', { sourceOrigin: { startLine: 11, startColumn: 7 } });
    const scene = createDiagramScene(model);
    const [, assignment, output] = scene.groups[0].nodes;
    assert.equal(assignment.label.text, "a = VERDAD");
    assert.equal(assignment.location.startColumn, 7);
    assert.equal(output.location.startLine, 12);
    assert.equal(output.location.startColumn, 1);
    assert.ok(output.label.text.includes('"a  & <b> á"'));
    for (const direction of ["TB", "LR"]) {
        for (const connectionStyle of ["curved", "straight", "orthogonal"]) {
            const variant = createDiagramScene(model, { direction, connectionStyle });
            assert.deepEqual(variant, { ...scene, direction, connectionStyle });
        }
    }
});

test("la escena es serializable e inmutable sin congelar ni retener datos mutables de entrada", () => {
    const packet = mutablePacket(project("a = 1"));
    const scene = createDiagramScene(packet);
    const snapshot = JSON.parse(JSON.stringify(scene));
    assert.deepEqual(snapshot, scene);
    assert.deepEqual(structuredClone(scene), snapshot);
    packet.nodes[1].location.startLine++;
    packet.nodes[1].label = "otro";
    packet.edges[0].identity.insertion.index++;
    assert.deepEqual(scene, snapshot);
    function checkFrozen(value) {
        if (!value || typeof value !== "object") { return; }
        assert.ok(Object.isFrozen(value));
        Object.values(value).forEach(checkFrozen);
    }
    checkFrozen(scene);
});

test("dos conexiones paralelas no se deduplican por sus extremos ni por su texto", () => {
    const packet = mutablePacket();
    const copy = structuredClone(packet.edges[0]);
    copy.identity.id = "edge:E2";
    copy.identity.modelId = "E2";
    packet.edges.push(copy);
    const [first, second] = createDiagramScene(packet).groups[0].edges;
    assert.equal(first.id, "E1");
    assert.equal(second.id, "E2");
});

test("se rechazan identidades ambiguas, conexiones entre ámbitos y vocabulario desconocido", () => {
    const model = mutablePacket();
    assert.throws(() => createDiagramScene(model, { direction: "BT" }), /dirección/);
    assert.throws(() => createDiagramScene(model, { connectionStyle: "step" }), /estilo/);
    assert.throws(() => createDiagramScene(structuredClone(createDefaultDiagram())), /falta la identidad/);
    const [start, end] = model.nodes;
    end.identity.id = start.identity.id;
    assert.throws(() => createDiagramScene(model), /repetido/);
    start.type = "unknown";
    assert.throws(() => createDiagramScene(model), /tipo de nodo/);
    const grouped = mutablePacket(project("Principal()\n    escribir 1"));
    const [fn, global] = grouped.subgraphs;
    global.edges[0].identity.insertion.scopeId = fn.id;
    assert.throws(() => createDiagramScene(grouped), /inserción fuera de su ámbito/);
    fn.edges[0].target = global.nodes[0].id;
    assert.throws(() => createDiagramScene(grouped), /extremos en su ámbito/);
});

test("una escena incoherente no llega al motor ni produce una vista exportable", async () => {
    let calls = 0;
    const session = createDiagramRenderSession({ render() { calls++; } });
    const model = mutablePacket();
    model.edges[0].identity.sourceNodeId = "N2";
    await assert.rejects(session.start({ model, documentVersion: 1 }).ready, /extremos incompatibles/);
    assert.equal(calls, 0);
    await assert.rejects(session.exportSvg({ expectedDocumentVersion: 1 }), /vigente/);
    session.dispose();
});
