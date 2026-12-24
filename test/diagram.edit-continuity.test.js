import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
    findEditFocus, followDiagramEntity, rebaseInsertionDraft, rebaseNodeDraft
} from "../frontend/src/editor/DiagramEditContinuity.js";
import {
    createDiagramNodeDeleteIntent, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import {
    createDiagramInsertionDraft, createDiagramInsertionIntent, selectDiagramInsertionFigure, updateDiagramInsertionDraft
} from "../frontend/src/editor/DiagramInsertionEditorModel.js";
import { createDiagramFunctionDraft, createDiagramFunctionIntent } from "../frontend/src/editor/DiagramFunctionEditorModel.js";
import { getDiagramEdges, getDiagramNodes } from "../src/api/shared/visualization.js";
import { DiagramSourceEditService } from "../src/diagram/editing/DiagramSourceEditService.js";
import { applyPlan } from "./support/DiagramHostHarness.js";
import { project } from "./fixtures/diagram-layout.js";

const SOURCE = `AUX(n)
    escribir n
    escribir n
    retornar n

Principal()
    x = 1
    leer x
    si x > 0
        escribir x
    mientras x < 3
        x = x + 1
    escribir x`;
const model = project(SOURCE);
const byLabel = (diagram, label, nth = 0) => getDiagramNodes(diagram).filter(node => node.label === label)[nth];
const follow = (label, next, nth = 0) => {
    const diagram = project(next);
    const id = followDiagramEntity(model, diagram, byLabel(model, label, nth).identity.id);
    return id && getDiagramNodes(diagram).find(node => node.identity.id === id);
};
const editor = new DiagramSourceEditService();
const apply = (source, intent) => applyPlan(source, editor.plan({
    sourceCode: source, documentVersion: 1, expectedDocumentVersion: 1, wholeDocument: true,
    sourceOrigin: { startLine: 1, startColumn: 1 }, intent
}));

test("selección: sigue a la misma figura aunque su posición cambie, también entre instrucciones iguales", () => {
    const shifted = SOURCE.replace("    x = 1\n", "    k = 0\n    x = 1\n");
    const read = follow("Entrada x", shifted);
    assert.equal(read.label, "Entrada x");
    assert.equal(read.identity.id, "node:function_Principal/body/statement:2");
    // Dentro de un bloque cuyo contenedor también se desplaza.
    assert.match(follow("Salida x", shifted).identity.id, /statement:3\/then\/statement:0$/u);
    // Dos «escribir n»: conserva cuál era.
    const above = SOURCE.replace("AUX(n)\n", "AUX(n)\n    leer n\n");
    assert.match(follow("Salida n", above, 0).identity.id, /statement:1$/u);
    assert.match(follow("Salida n", above, 1).identity.id, /statement:2$/u);
    assert.equal(followDiagramEntity(model, model, byLabel(model, "x = 1").identity.id), byLabel(model, "x = 1").identity.id);
});

test("selección: se suelta si la figura cambió o desapareció, nunca pasa a la que ocupó su lugar", () => {
    assert.equal(follow("Entrada x", SOURCE.replace("leer x", "leer z")), null);
    assert.equal(follow("Entrada x", SOURCE.replace("    leer x\n", "")), null);
    assert.equal(follow("x = 1", SOURCE.replace("x = 1", "x = 2")), null);
    assert.equal(follow("Salida n", SOURCE.replace("    escribir n\n    escribir n\n", "    leer n\n"), 1), null);
    assert.equal(followDiagramEntity(model, project(""), byLabel(model, "x = 1").identity.id), null);
    assert.equal(followDiagramEntity(model, model, "node:no/existe"), null);
    assert.equal(followDiagramEntity(null, model, byLabel(model, "x = 1").identity.id), null);
});

test("selección: dos cambios separados sólo se siguen si la figura es inconfundible", () => {
    const both = SOURCE.replace("    x = 1\n", "    k = 0\n    x = 1\n").replace("x = x + 1", "x = x + 2");
    assert.equal(follow("Entrada x", both).label, "Entrada x");
    const ambiguous = SOURCE.replace("AUX(n)", "AUX(m)").replace("retornar n", "retornar 0");
    assert.equal(follow("Salida n", ambiguous, 0), null);
});

test("selección: una flecha se reconoce por su relación y sus extremos, no por su número", () => {
    const edge = getDiagramEdges(model).find(({ source, target }) =>
        source === byLabel(model, "x = 1").id && target === byLabel(model, "Entrada x").id);
    const next = project(SOURCE.replace("    retornar n\n", "    si n > 0\n        leer n\n    retornar n\n"));
    const id = followDiagramEntity(model, next, edge.identity.id);
    assert.notEqual(id, edge.identity.id, "El caso debe renumerar las conexiones");
    const moved = getDiagramEdges(next).find(item => item.identity.id === id);
    assert.deepEqual(moved.identity.insertion, edge.identity.insertion);
    // Con otra instrucción en medio ya no es el mismo punto de inserción.
    assert.equal(followDiagramEntity(model, project(SOURCE.replace("    leer x\n", "    k = 0\n    leer x\n")), edge.identity.id), null);
});

test("borrador: conserva lo escrito y actualiza el destino; no mezcla instrucciones distintas", () => {
    const base = createDiagramNodeEditorDraft(byLabel(model, "Entrada x"));
    const typed = updateDiagramNodeEditorDraft(base, "variables", "x, k");
    const next = project(SOURCE.replace("    x = 1\n", "    k = 0\n    x = 1\n"));
    const moved = createDiagramNodeEditorDraft(byLabel(next, "Entrada x"));
    const rebased = rebaseNodeDraft(typed, base, moved);
    assert.deepEqual(rebased, { ...moved, values: { variables: "x, k" } });
    assert.notEqual(rebased.source.location.startLine, base.source.location.startLine);
    // El Host acepta la intención sobre la revisión nueva.
    const source = SOURCE.replace("    x = 1\n", "    k = 0\n    x = 1\n");
    assert.equal(apply(source, createDiagramNodeEditIntent(rebased)), source.replace("leer x", "leer x, k"));
    const other = createDiagramNodeEditorDraft(byLabel(model, "x = 1"));
    assert.equal(rebaseNodeDraft(typed, base, other), other);

    const edge = getDiagramEdges(model).find(item => item.source === byLabel(model, "x = 1").id);
    const insertion = createDiagramInsertionDraft(edge);
    const chosen = updateDiagramInsertionDraft(selectDiagramInsertionFigure(insertion, "write"), "expressions", '"hola"');
    assert.deepEqual(rebaseInsertionDraft(chosen, insertion), chosen);
    // Fuera de una función no se puede retornar: se descarta esa elección.
    const inFunction = createDiagramInsertionDraft(getDiagramEdges(model).find(item => item.identity.insertion?.scopeId === "function_AUX"), "return");
    const top = createDiagramInsertionDraft(getDiagramEdges(model).find(item => item.identity.insertion?.scopeId === "top_level"));
    if (!top.choices.some(choice => choice.figure === "return")) { assert.equal(rebaseInsertionDraft(inFunction, top), top); }
});

test("foco: tras editar queda en la figura editada, la nueva o la que ocupa su lugar", () => {
    const after = (intent, before) => {
        const next = project(apply(SOURCE, intent));
        const id = findEditFocus(next, intent, before);
        return getDiagramNodes(next).find(node => node.identity.id === id)?.label;
    };
    const read = byLabel(model, "Entrada x");
    assert.equal(after(createDiagramNodeEditIntent(updateDiagramNodeEditorDraft(
        createDiagramNodeEditorDraft(read), "variables", "z")), read.identity), "Entrada z");
    assert.equal(after(createDiagramNodeDeleteIntent(read), read.identity), "x > 0");
    const last = byLabel(model, "Salida x", 1);
    assert.equal(after(createDiagramNodeDeleteIntent(last), last.identity), "Fin", "La última cede su lugar al cierre");
    const declaration = byLabel(model, "AUX(n)");
    assert.equal(after(createDiagramNodeEditIntent(updateDiagramNodeEditorDraft(
        createDiagramNodeEditorDraft(declaration), "identifier", "Mostrar")), declaration.identity), "Mostrar(n)");
    assert.ok(after(createDiagramNodeDeleteIntent(declaration), declaration.identity), "Sin la función, otra figura");
    assert.equal(after(createDiagramFunctionIntent(createDiagramFunctionDraft())), "Funcion(parametro)");
    const edge = getDiagramEdges(model).find(item => item.source === byLabel(model, "x = 1").id);
    assert.equal(after(createDiagramInsertionIntent(updateDiagramInsertionDraft(
        selectDiagramInsertionFigure(createDiagramInsertionDraft(edge), "write"), "expressions", '"nueva"'))), 'Salida "nueva"');
    assert.equal(findEditFocus(model, null), null);
});

test("panel: los manejadores de edición no inician otro dibujo y cada selección monta su formulario", () => {
    const source = readFileSync(new URL("../frontend/src/preview/DiagramPreview.jsx", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const start = source.indexOf("rendering.start({");
    const dependencies = source.slice(start).match(/\n {4}\}, \[([^\]]*)\]\);/u)[1];
    // Sólo lo que cambia el dibujo: ni la revisión ni un modelo que se ve igual.
    assert.match(dependencies, /\bdrawing\b/u);
    assert.doesNotMatch(dependencies, /onNodeSelect|onEntitySelect|themeConfig|focusedModel|DocumentVersion/u);
    assert.equal(source.match(/key=\{selectionSession\}/gu).length, 2);
});
