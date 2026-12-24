import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diagramPerformanceCorpus as corpus } from "./fixtures/diagram-performance-corpus.v1.js";
import { digest, projectCase, summarize } from "../scripts/diagram/reference.mjs";
import { getDiagramNodes, getDiagramEdges, restoreDiagramModel } from "../src/api/shared/visualization.js";
import { decodeVisualizationMessage } from "../src/api/shared/webview.js";

const readBaseline = name => JSON.parse(readFileSync(
    new URL(`../docs/visualization/baselines/${name}.v1.json`, import.meta.url), "utf8"));
const baseline = readBaseline("mermaid");
const native = readBaseline("native");

test("rendimiento: las entradas v1 son únicas y corresponden a la medición publicada", () => {
    assert.equal(baseline.schemaVersion, 1);
    assert.equal(corpus.length, 16);
    assert.equal(new Set(corpus.map(item => item.id)).size, corpus.length);
    assert.equal(digest(JSON.stringify(corpus)), baseline.corpusSha256);
    assert.deepEqual(baseline.cases.map(item => item.id), corpus.map(item => item.id));
});

test("rendimiento: CLRS → análisis → modelo → canal → restauración conserva el grafo de referencia", () => {
    for (const [i, item] of corpus.entries()) {
        const { packet, input } = projectCase(item);
        const expected = baseline.cases[i];
        for (const key of ["sourceSha256", "sourceUnits", "modelSha256", "nodes", "edges", "groups"]) {
            assert.equal(input[key], expected[key], item.id + ": " + key);
        }
        const message = decodeVisualizationMessage("diagram", "host_to_webview", JSON.parse(packet));
        assert.equal(message.projection.status, item.source ? "ready" : "idle");
        assert.equal(message.type, "diagram-model");
        const model = restoreDiagramModel(message.projection.model);
        const nodes = getDiagramNodes(model);
        const edges = getDiagramEdges(model);
        assert.equal(new Set(nodes.map(n => n.identity.id)).size, input.nodes);
        assert.equal(new Set(edges.map(e => e.identity.id)).size, input.edges);
        if (item.linear) {
            const size = Number(item.id.split("-")[1]);
            assert.equal(nodes.length, size);
            assert.equal(nodes[0].label, "Inicio");
            assert.equal(nodes.at(-1).label, "Fin");
            assert.equal(edges.length, size - 1);
            // El ensayo de último paso presupone este orden y ninguna bifurcación.
            for (const [index, edge] of edges.entries()) {
                assert.equal(edge.source, nodes[index].id);
                assert.equal(edge.target, nodes[index + 1].id);
            }
        }
    }
});

test("rendimiento: catálogo de las nueve figuras, operaciones editables y ambas direcciones de para", () => {
    const { model } = projectCase(corpus.find(item => item.id === "catalog"));
    const nodes = getDiagramNodes(model);
    assert.deepEqual(new Set(nodes.map(n => n.type)), new Set([
        "start", "return", "read", "write", "call", "decision", "preparation", "process", "merge"
    ]));
    assert.deepEqual(new Set(nodes.map(n => n.identity.figure).filter(Boolean)), new Set([
        "assignment", "read", "write", "return", "function-call", "function-declaration",
        "if", "while", "for-to", "for-downto"
    ]));
});

test("rendimiento: aísla los dos límites de Mermaid sin exigir que un motor futuro falle", () => {
    const byId = id => baseline.cases.find(item => item.id === id);
    const edge = byId("linear-501");
    const over = byId("linear-502");
    assert.equal(edge.edges, 500);
    assert.equal(over.edges, 501);
    assert.ok(over.definitionUnits < 50_000);
    assert.equal(edge.status, "ok");
    assert.equal(over.status, "edge-limit");
    const short = byId("text-below");
    const long = byId("text-above");
    assert.equal(short.nodes, long.nodes);
    assert.equal(short.edges, long.edges);
    assert.ok(long.edges < 500 && short.definitionUnits <= 50_000 && long.definitionUnits > 50_000);
    assert.equal(short.status, "ok");
    assert.equal(long.status, "text-limit");
});

test("rendimiento: la evidencia distingue casos exitosos, avisos y rechazos sin umbral de tiempo en CI", () => {
    assert.ok(baseline.rounds >= 5 && baseline.warmups >= 1);
    assert.deepEqual(baseline.statistics, ["p50", "p95"]);
    const expectedLimits = { "linear-502": "edge-limit", "linear-1000": "text-limit", "text-above": "text-limit" };
    for (const { id, status, metrics, domElements } of baseline.cases) {
        assert.equal(status, expectedLimits[id] ?? "ok", id);
        for (const key of ["analysisMs", "projectionMs", "encodeMs", "decodeMs", "definitionMs", "prepareMs", "engineMs"]) {
            assert.ok(Object.hasOwn(metrics, key), key);
        }
        // El aviso por texto excesivo sí se monta como SVG, a diferencia del rechazo por aristas.
        assert.equal(Object.hasOwn(metrics, "mountMs"), status !== "edge-limit");
        for (const key of ["bindMs", "minimapMs", "frameMs", "renderMs", "searchMs", "centerMs",
            "interactionFrameMs", "exportMs", "svgUnits", "svgBytes", "liveHeapDeltaBytes", "disposedHeapDeltaBytes"]) {
            assert.equal(Object.hasOwn(metrics, key), status === "ok", id + ": " + key);
        }
        assert.equal(Object.hasOwn(metrics, "stepMs"), status === "ok" && id.startsWith("linear-"));
        assert.equal(domElements > 0, status === "ok");
        for (const [name, pair] of Object.entries(metrics)) {
            assert.equal(pair.length, 2);
            assert.ok(pair.every(Number.isFinite) && pair[0] <= pair[1], name);
            if (!name.endsWith("DeltaBytes")) { assert.ok(pair[0] >= 0, name); }
        }
    }
});

test("rendimiento: el motor nativo dibuja las 16 entradas con las mismas medidas que la referencia", () => {
    const keys = Object.keys(baseline.cases.find(item => item.id === "linear-501").metrics).sort();
    assert.equal(native.engine, "native");
    assert.equal(native.corpusSha256, baseline.corpusSha256);
    assert.deepEqual([native.warmups, native.statistics], [baseline.warmups, baseline.statistics]);
    assert.ok(native.rounds >= 5);
    for (const [i, item] of native.cases.entries()) {
        const reference = baseline.cases[i];
        for (const key of ["id", "sourceSha256", "modelSha256", "nodes", "edges", "groups"]) {
            assert.equal(item[key], reference[key], item.id + ": " + key);
        }
        assert.equal(item.status, "ok", item.id);
        assert.deepEqual(Object.keys(item.metrics).sort(),
            keys.filter(key => key !== "stepMs" || item.id.startsWith("linear-")), item.id);
        // Presupuesto de recursos: es un recuento, no depende del reloj ni del equipo.
        if (reference.domElements) { assert.ok(item.domElements <= reference.domElements, item.id); }
    }
    assert.equal(native.cases.length, corpus.length);
});

test("rendimiento: percentiles por rango más próximo, sin omitir muestras inválidas", () => {
    const rows = Array.from({ length: 20 }, (_, index) => ({ ms: 20 - index }));
    assert.deepEqual(summarize(rows), { ms: [10, 19] });
    assert.deepEqual(summarize([{ ms: 3 }, { ms: 5 }, { ms: 1 }]), { ms: [3, 5] });
    assert.throws(() => summarize([]));
    assert.throws(() => summarize([{ ms: 1 }, { ms: NaN }]));
    assert.throws(() => summarize([{ ms: 1 }, { bytes: 1 }]));
});
