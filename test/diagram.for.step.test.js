import test from "node:test";
import assert from "node:assert/strict";

import { readDiagram } from "./support/DiagramReading.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import {
    createDiagramNodeEditIntent,
    createDiagramNodeEditorDraft,
    updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { parseSource, planEdit } from "./support/ProgramReader.js";

function forNode(source, figure) {
    return getDiagramEntities(readDiagram(source)).find(entity =>
        entity.identity?.entityType === "node" &&
        entity.identity?.figure === figure
    );
}

const wireEditIntent = intent => decodeVisualizationMessage("diagram", "webview_to_host",
    JSON.parse(JSON.stringify(createVisualizationMessage("diagram", "webview_to_host", {
        type: "diagram-edit", requestId: "paso-1", expectedDocumentVersion: 1, intent
    })))).intent;

function editFor(source, figure, field, value) {
    const draft = updateDiagramNodeEditorDraft(
        createDiagramNodeEditorDraft(forNode(source, figure)),
        field,
        value
    );
    const plan = planEdit({
        sourceCode: source,
        sourceOrigin: { startLine: 1, startColumn: 1 },
        documentVersion: 1,
        expectedDocumentVersion: 1,
        intent: wireEditIntent(createDiagramNodeEditIntent(draft))
    });

    return [...plan.edits]
        .sort((left, right) => right.startOffset - left.startOffset)
        .reduce((current, edit) =>
            current.slice(0, edit.startOffset) + edit.newText + current.slice(edit.endOffset), source);
}

test("el diagrama muestra el paso escrito y lo ofrece en el editor del nodo", () => {
    const stepped = forNode("Principal()\n    para i = 0 hasta n paso 2 * k\n        escribir(i)", "for-to");
    const implicit = forNode("Principal()\n    para j = 9 bajahasta 0\n        escribir(j)", "for-downto");

    assert.equal(stepped.label, "Para i = 0 hasta n paso 2 * k");
    assert.deepEqual(stepped.identity.editor, {
        variable: "i",
        initialValue: "0",
        finalValue: "n",
        step: "2 * k"
    });
    assert.equal(implicit.label, "Para j = 9 bajahasta 0");
    assert.equal(implicit.identity.editor.step, "");

    const draft = createDiagramNodeEditorDraft(implicit);

    assert.deepEqual(draft.fields.map(field => [field.name, field.label, field.required]), [
        ["variable", "Variable", true],
        ["initialValue", "Inicialización", true],
        ["finalValue", "Bajahasta", true],
        ["step", "Paso", false]
    ]);
});

test("editar el paso desde el diagrama agrega, cambia o retira la cláusula", () => {
    const source = "Principal()\n    para i = 0 hasta 10\n        escribir(i)";
    const added = editFor(source, "for-to", "step", "3");

    assert.equal(added.split("\n")[1], "    para i = 0 hasta 10 paso 3");

    const changed = editFor(added, "for-to", "step", "k + 1");

    assert.equal(changed.split("\n")[1], "    para i = 0 hasta 10 paso k + 1");

    const removed = editFor(changed, "for-to", "step", "  ");

    assert.equal(removed.split("\n")[1], "    para i = 0 hasta 10");

    const descending = editFor(
        "Principal()\n    para j = 9 bajahasta 0\n        escribir(j)",
        "for-downto",
        "step",
        "2"
    );

    assert.equal(descending.split("\n")[1], "    para j = 9 bajahasta 0 paso 2");
});

test("el recorrido del diagrama con paso visita las figuras como sin paso", () => {
    // El runtime marca el inicio, la condición (en el límite) y el
    // incremento (en la expresión del paso, columna 29).
    const at = (index, startLine, startColumn) => ({ index, location: { startLine, startColumn } });
    const model = build(parseSource("para i = 4 bajahasta 1 paso 3\n    escribir i").ast);
    const trace = createDiagramPlaybackTrace(model, {
        traceId: "paso",
        status: "correct",
        steps: [at(0, 1, 10), at(1, 1, 22), at(2, 2, 5), at(3, 1, 29), at(4, 1, 22), at(5, 2, 5), at(6, 1, 29), at(7, 1, 22)]
    });

    assert.deepEqual(trace.steps.map(step => findDiagramExecutionNode(model, step)?.label), [
        "Inicio",
        "Para i = 4 bajahasta 1 paso 3",
        "Salida i",
        "Para i = 4 bajahasta 1 paso 3",
        "Salida i",
        "Para i = 4 bajahasta 1 paso 3",
        "Fin"
    ]);
});
