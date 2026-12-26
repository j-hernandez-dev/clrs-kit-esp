import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
    createDiagramPlaybackTrace, findDiagramExecutionNode, projectDiagramExecutionEdges
} from "../src/diagram/execution/DiagramExecutionProjection.js";
import { DIAGRAM_NODE_ROLES, getDiagramEdges } from "../src/diagram/model/DiagramEditableIdentity.js";
import { getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { createDiagramModelPacket, isDiagramModelPacket, restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";

/**
 * Recorridos exactos: un programa, lo que cuenta su ejecución (`runtime`) y los
 * pasos que se ven, cada uno con su figura, su clase, su marco y las flechas por
 * las que se llega.
 */
const corpus = JSON.parse(readFileSync(new URL("./fixtures/diagram-execution-corpus.v1.json", import.meta.url), "utf8"));

for (const { id, name, source, runtime, expected, status = "correct", absentLines = [], absentRelations = [] } of corpus.cases) {
    test(`recorrido visual ${id}: ${name}`, () => {
        const { ast } = parseSource(source.join("\n"));

        new SemanticAnalyzer().analyze(ast);

        const original = build(ast);
        const packet = JSON.parse(JSON.stringify(createDiagramModelPacket(original)));

        assert.equal(isDiagramModelPacket(packet), true);

        // El modelo que recibe la vista, después de cruzar el canal.
        const diagram = restoreDiagramModel(packet);

        assert.deepEqual(diagram, original);

        const steps = runtime.map(readRuntimeStep);
        const before = JSON.stringify([steps, diagram]);
        const playback = createDiagramPlaybackTrace(diagram, { traceId: `corpus-${id}`, status, truncated: false, steps });
        const nodes = playback.steps.map(step => findDiagramExecutionNode(diagram, step));
        const edges = new Map(getDiagramEdges(diagram).map(edge => [edge.identity.modelId, edge]));

        assert.deepEqual(playback.steps.map(({ presentation }, index) => [
            nodes[index]?.id ?? null, nodes[index]?.label ?? null, presentation.kind, presentation.frameId ?? null,
            presentation.incomingTransition.edgeIds.map(edgeId => [edgeId, edges.get(edgeId).identity.relation, edges.get(edgeId).label])
        ]), expected);
        assert.equal(JSON.stringify([steps, diagram]), before, "Reproducir no cambia la traza ni el modelo.");
        assert.equal(getDiagramNodes(diagram).filter(({ identity }) => identity.role === DIAGRAM_NODE_ROLES.GLOBAL_START).length, 1);

        assertFrames(playback.steps, runtime);
        assertPrefixes(diagram, playback.steps, nodes, expected);

        for (const line of absentLines) {
            const skipped = getDiagramNodes(diagram).filter(({ location }) => location?.startLine === line);

            assert.ok(skipped.length > 0 && skipped.every(node => !nodes.includes(node)), `No se pasa por la línea ${line}.`);
        }

        for (const relation of absentRelations) {
            assert.ok(expected.every(row => row[4].every(edge => edge[1] !== relation)), `No se recorre ${relation}.`);
        }
    });
}

/** Cada paso sale de un suceso, en su orden, y cada función sabe quién la llamó. */
function assertFrames(steps, runtime) {
    const origins = steps.map(({ presentation }) => presentation.originIndex).filter(index => index != null);

    assert.deepEqual(origins, origins.toSorted((left, right) => left - right));

    for (const { presentation: { kind, originIndex, frameId, parentFrameId = null } } of steps) {
        if (kind === "function-entry") { assert.deepEqual([frameId, parentFrameId], runtime[originIndex].slice(4)); }
    }
}

/** En cualquier paso se ve sólo lo recorrido hasta él: así funciona retroceder. */
function assertPrefixes(diagram, steps, nodes, expected) {
    const edges = new Set(), visited = new Set();

    for (const [index, [nodeId, , , , incoming]] of expected.entries()) {
        const arrivals = incoming.map(([edgeId]) => edgeId);

        if (index > 0) { visited.add(expected[index - 1][0]); }
        for (const edgeId of arrivals) { edges.add(edgeId); }

        const projection = projectDiagramExecutionEdges(diagram, steps, nodes, index);

        assert.equal(projection.activeTargetId, nodeId);
        assert.deepEqual(projection.activePath.map(({ identity }) => identity.modelId), arrivals);
        assert.deepEqual(projection.visited.map(({ identity }) => identity.modelId), [...edges]);
        assert.deepEqual(projection.visitedNodeIds, [...visited]);
    }
}

function readRuntimeStep([startLine, startColumn, kind, functionName, frameId, parentFrameId], index) {
    return {
        index, location: { startLine, startColumn },
        ...(kind && { flow: { kind, contextId: 1, functionName, frameId, ...(parentFrameId != null && { parentFrameId }) } })
    };
}
