import assert from "node:assert/strict";
import test from "node:test";

import { describeCall, listCallableFunctions } from "../frontend/src/editor/DiagramCallCatalog.js";
import { findFunctionStart, focusDiagram, getDiagramScopes } from "../frontend/src/navigation/DiagramNavigation.js";
import { createVisualizationMessage } from "../src/api/shared/webview.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { findBlock, findStatement } from "../src/diagram/model/ProgramPaths.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { openDiagram } from "./support/DiagramEditContrast.js";
import { createServices, createSession } from "./support/DiagramHostHarness.js";
import { DiagramDocumentProjection } from "../src/diagram/document/DiagramDocumentProjection.js";
import { createRandom, createValidPrograms, programText } from "./support/RandomPrograms.js";

/** Funciones declaradas dentro de otras: cada una con su marco, su flujo y su identidad. */

const SOURCE = [
    "F(n)", "    a = 1", "    G(x)", "        retornar x * 2", "    si a > 0", "        a = G(a)", "    retornar a", "",
    "G(x)", "    retornar x", "", "Principal()", "    escribir F(1), G(2)"
].join("\n");

const labelsOf = nodes => new Map(nodes.map(({ id, label, type }) => [id, label || type]));

test("cada función tiene su marco, y el flujo de la que la contiene pasa de largo", () => {
    const { capture, model } = openDiagram(SOURCE);

    assert.deepEqual(model.subgraphs.map(({ id, title }) => [id, title]), [
        ["function_F", "F"], ["function_G", "G"], ["function_G-2", "G"], ["function_Principal", "Principal"], ["top_level", "Flujo global"]
    ]);

    const [outer] = model.subgraphs;
    const labels = labelsOf(outer.nodes);

    assert.deepEqual(outer.edges.map(({ source, target }) => `${labels.get(source)} → ${labels.get(target)}`), [
        "F(n) → a = 1", "a = 1 → a > 0", "a > 0 → a = G(a)", "a > 0 → merge", "a = G(a) → merge", "merge → Retornar a"
    ]);
    // Antes el canal rechazaba el modelo y no se dibujaba nada.
    assert.doesNotThrow(() => createVisualizationMessage("diagram", "host_to_webview", {
        type: "diagram-model", projection: capture.presentation, sourceOrigin: null, documentVersion: 1, wholeDocument: true, selection: null
    }));
    assert.equal(getDiagramScopes(model).length, 6);
    assert.equal(focusDiagram(model, "function_G-2").subgraphs[0].nodes[1].label, "Retornar x");
    assert.equal(findFunctionStart(model, "G").label, "G(x)");
});

test("en los programas al azar, ninguna flecha sale de su marco y cada identidad lleva a su instrucción", () => {
    const isValid = source => { try { parseSource(source); return true; } catch { return false; } };

    for (const program of createValidPrograms(createRandom(3), 150, isValid)) {
        const { ast } = parseSource(programText(program));
        const model = build(ast);
        const identities = getDiagramEntities(model).map(({ identity }) => identity);

        assert.equal(new Set(identities.map(({ id }) => id)).size, identities.length);

        for (const { nodes, edges } of [model, ...model.subgraphs]) {
            const own = new Set(nodes.map(({ id }) => id));

            assert.ok(edges.every(({ source, target }) => own.has(source) && own.has(target)));
        }

        for (const { id, editable, readOnly, materialization, source, insertion } of identities) {
            if (insertion != null) { assert.ok(insertion.index <= findBlock(ast.statements, insertion.containerId).statements.length); }
            if (source == null || !editable || readOnly || materialization != null) { continue; }

            const { statement, part } = findStatement(ast.statements, id);

            assert.equal(statement.type, source.type);
            if (part === 0) { assert.equal((statement.identifier?.location ?? statement.location).startLine, source.location.startLine); }
        }
    }
});

test("al reproducir se entra en la función que se llamó, aunque otra se llame igual", () => {
    const model = build(parseSource(SOURCE).ast);
    const at = startLine => ({ startLine, startColumn: 1, endLine: startLine, endColumn: 5 });
    const enter = (functionName, line, frameId, parentFrameId = null) =>
        ({ location: at(line), flow: { kind: "enter", functionName, contextId: 0, frameId, parentFrameId } });
    const leave = (functionName, line, frameId) => ({ location: at(line), flow: { kind: "return", functionName, contextId: 0, frameId } });
    const step = (line, frameId) => ({ location: at(line), flow: { kind: "statement", contextId: 0, frameId } });
    const steps = [
        step(12), enter("Principal", 12, 1), step(13, 1),
        enter("F", 1, 2, 1), step(2, 2), step(5, 2), step(6, 2), enter("G", 3, 3, 2), step(4, 3), leave("G", 4, 3), step(7, 2), leave("F", 7, 2),
        enter("G", 9, 4, 1), step(10, 4), leave("G", 10, 4), leave("Principal", 13, 1)
    ].map((item, index) => ({ index, ...item }));
    const playback = createDiagramPlaybackTrace(model, { traceId: "t", status: "correct", steps });
    const shown = playback.steps.map(item => {
        const node = findDiagramExecutionNode(model, item);

        return `${node.identity.scopeId}: ${node.label}`;
    });

    assert.deepEqual(shown, [
        "top_level: Inicio", "top_level: Principal()", "function_Principal: Principal()", "function_Principal: Salida F(1), G(2)",
        "function_F: F(n)", "function_F: a = 1", "function_F: a > 0", "function_F: a = G(a)", "function_G: G(x)", "function_G: Retornar x * 2",
        "function_F: Retornar a", "function_G-2: G(x)", "function_G-2: Retornar x", "function_Principal: Fin", "top_level: Fin"
    ]);
    assert.ok(playback.steps.every(({ presentation }) => presentation.incomingTransition.kind !== "gap"));
});

test("un si que no se cumple y cuyo cuerpo es un ciclo enciende la flecha de No", () => {
    const model = build(parseSource("si a\n    para i = 1 hasta 2\n        escribir i\nescribir 3").ast);
    const at = startLine => ({ startLine, startColumn: 1, endLine: startLine, endColumn: 2 });
    const { steps } = createDiagramPlaybackTrace(model, { traceId: "t", status: "correct", steps: [{ index: 0, location: at(1) }, { index: 1, location: at(4) }] });
    const labels = new Map(model.edges.map(({ identity, label }) => [identity.modelId, label]));

    assert.deepEqual(steps[2].presentation.incomingTransition.edgeIds.map(id => labels.get(id)), ["No", null]);
});

test("el formulario de llamadas conoce las funciones interiores", () => {
    const services = createServices({ "C:/p/main.clrs": SOURCE });
    const capture = new DiagramDocumentProjection({ documentAnalysisService: services.documentAnalysisService })
        .read(createSession("C:/p/main.clrs", SOURCE.replace("G(x)\n        retornar x * 2", "Interna(x, y1)\n        retornar x * 2").replace("a = G(a)", "a = Interna(a, 1)")));
    const functions = listCallableFunctions(capture.includes);

    assert.deepEqual(capture.includes.functions.map(({ name }) => name), ["F", "Interna", "G"]);
    assert.equal(describeCall(functions, "Interna", "a, 1").kind, "info");
    // De dos con el mismo nombre vale la que reciba esos argumentos.
    assert.equal(describeCall([...functions, { ...functions[2], parameters: ["x", "y1"] }], "G", "1, 2").kind, "info");
});
