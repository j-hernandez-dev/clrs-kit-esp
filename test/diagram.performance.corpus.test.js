import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { diagramPerformanceCorpus as corpus } from "./fixtures/diagram-performance-corpus.v1.js";
import { diagramStressCorpus as stressCorpus } from "./fixtures/diagram-stress-corpus.v1.js";
import { digest, projectCase, summarize } from "../scripts/diagram/reference.mjs";
import { getDiagramNodes, getDiagramEdges, restoreDiagramModel } from "../src/api/shared/visualization.js";
import { decodeVisualizationMessage, MAX_DIAGRAM_SVG_UNITS } from "../src/api/shared/webview.js";

const readBaseline = name => JSON.parse(readFileSync(
    new URL(`../docs/visualization/baselines/${name}.json`, import.meta.url), "utf8"));
const baseline = readBaseline("diagram.v1");
const stress = readBaseline("diagram-stress.v1");

test("rendimiento: las entradas son únicas y corresponden a la medición publicada", () => {
    assert.equal(corpus.length, 16);
    for (const [report, cases] of [[baseline, corpus], [stress, stressCorpus]]) {
        assert.equal(report.schemaVersion, 2);
        assert.equal(new Set(cases.map(item => item.id)).size, cases.length);
        assert.equal(digest(JSON.stringify(cases)), report.corpusSha256);
        assert.deepEqual(report.cases.map(item => item.id), cases.map(item => item.id));
    }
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

// Sin umbrales de tiempo: dependen del equipo. Los recuentos no.
test("rendimiento: todos los casos se dibujan completos, montando sólo lo que se ve", () => {
    assert.ok(baseline.rounds >= 5 && baseline.warmups >= 1 && stress.rounds >= 3);
    assert.ok(stress.cases.some(item => item.nodes > 10_000));
    for (const { id, status, nodes, metrics, domElements } of [...baseline.cases, ...stress.cases]) {
        assert.equal(status, "ok", id);
        assert.ok(domElements > 0 && domElements <= (nodes > 400 ? 2500 : 16 * nodes), `${id}: ${domElements} elementos`);
        assert.ok(metrics.svgUnits[1] <= MAX_DIAGRAM_SVG_UNITS, id + ": se puede exportar");
        for (const key of ["analysisMs", "projectionMs", "encodeMs", "decodeMs", "sceneMs", "measureMs", "layoutMs", "mountMs", "bindMs",
            "minimapMs", "frameMs", "renderMs", "searchMs", "centerMs", "interactionFrameMs", "exportMs", "svgUnits", "svgBytes",
            "liveHeapDeltaBytes", "disposedHeapDeltaBytes"]) {
            assert.ok(Object.hasOwn(metrics, key), id + ": " + key);
        }
        assert.equal(Object.hasOwn(metrics, "stepMs"), id.startsWith("linear-"));
        for (const [name, pair] of Object.entries(metrics)) {
            assert.equal(pair.length, 2);
            assert.ok(pair.every(Number.isFinite) && pair[0] <= pair[1], name);
            if (!name.endsWith("DeltaBytes")) { assert.ok(pair[0] >= 0, name); }
        }
    }
});

test("rendimiento: percentiles por rango más próximo, sin omitir muestras inválidas", () => {
    const rows = Array.from({ length: 20 }, (_, index) => ({ ms: 20 - index }));
    assert.deepEqual(summarize(rows), { ms: [10, 19] });
    assert.deepEqual(summarize([{ ms: 3 }, { ms: 5 }, { ms: 1 }]), { ms: [3, 5] });
    assert.throws(() => summarize([]));
    assert.throws(() => summarize([{ ms: 1 }, { ms: NaN }]));
    assert.throws(() => summarize([{ ms: 1 }, { bytes: 1 }]));
});
