import { createExampleInsertionIntent } from "./support/DiagramExamples.js";
import test from "node:test";
import assert from "node:assert/strict";

import {
    findBlockCommentContinuationLines,
    findCommentRanges,
    maskComments
} from "../src/language/SourceComments.js";
import {
    createDiagramInsertionDraft,
    selectDiagramInsertionFigure
} from "../frontend/src/editor/DiagramInsertionEditorModel.js";
import {
    createDiagramNodeDeleteIntent,
    createDiagramNodeEditIntent,
    createDiagramNodeEditorDraft,
    updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import { readDiagram } from "./support/DiagramReading.js";
import { createDiagramModelPacket, restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";
import { parseSource, planFromProjection, readProjection } from "./support/ProgramReader.js";

function ranges(source) {
    return findCommentRanges(source).map(comment => [
        comment.kind,
        source.slice(comment.startOffset, comment.endOffset),
        comment.terminated
    ]);
}

// --- Localización de comentarios -------------------------------------------

test("localiza comentarios de línea y de bloque con las reglas del lexer", () => {
    assert.deepEqual(ranges("x = 1 // fin\r\ny = 2 /* a\n b */ z"), [
        ["line", "// fin", true],
        ["block", "/* a\n b */", true]
    ]);
    assert.deepEqual(ranges("/* uno // dos */ // tres /* cuatro"), [
        ["block", "/* uno // dos */", true],
        ["line", "// tres /* cuatro", true]
    ]);
    assert.deepEqual(ranges('escribir "/* no */ // no" /**/'), [["block", "/**/", true]]);
    assert.deepEqual(ranges('escribir "\\" /* sigue en la cadena */"'), []);
    assert.deepEqual(ranges("x /* sin cerrar\ny"), [["block", "/* sin cerrar\ny", false]]);
    // Sin anidamiento y sin compartir el asterisco entre apertura y cierre.
    assert.deepEqual(ranges("/* a /* b */ c */"), [["block", "/* a /* b */", true]]);
    assert.deepEqual(ranges("/*/ x */"), [["block", "/*/ x */", true]]);
    // Un cierre suelto consume su barra: «*//» no abre un comentario de línea.
    assert.deepEqual(ranges("a *// b"), []);
    // Una cadena sin cerrar abarca su línea y no pasa de ella, como en el lexer.
    assert.deepEqual(ranges('" x /* y */ // z\n/* w */'), [["block", "/* w */", true]]);
});

test("enmascara sólo los comentarios de bloque sin mover posiciones", () => {
    const source = "x = 1 /* a\r\n   b */ // c\nF(/* G( */ 2)";
    const masked = maskComments(source, ["block"]);

    assert.equal(masked.length, source.length);
    assert.equal(masked, "x = 1     \r\n        // c\nF(         2)");
    assert.equal(maskComments("sin comentarios", ["block"]), "sin comentarios");
});

test("identifica las líneas que continúan un comentario de bloque", () => {
    assert.deepEqual([...findBlockCommentContinuationLines([
        "x = 1",
        "/*",
        " dos",
        "",
        " */ // fin",
        "y = 2 /* uno */",
        "z = 3 /* abre",
        "cierra */"
    ].join("\n"))], [3, 4, 5, 8]);
    assert.equal(findBlockCommentContinuationLines("/* a */\nb").size, 0);
});

// --- Edición desde el diagrama -----------------------------------------------

function buildDiagram(source) {
    return restoreDiagramModel(JSON.parse(JSON.stringify(createDiagramModelPacket(readDiagram(source)))));
}

function findEntity(source, predicate) {
    const entity = getDiagramEntities(buildDiagram(source)).find(predicate);
    assert.ok(entity, "No se encontró la entidad del diagrama.");
    return entity;
}

function findNode(source, figure, predicate = () => true) {
    return findEntity(source, entity =>
        entity.identity?.entityType === "node" &&
        entity.identity.figure === figure &&
        predicate(entity));
}

function edit(source, intent) {
    const session = {
        version: 1,
        getSource: () => source,
        getSourceOrigin: () => ({ startLine: 1, startColumn: 1 }),
        isWholeDocument: () => true
    };
    const plan = planFromProjection(
        readProjection(session),
        { expectedDocumentVersion: 1, intent }
    );

    return [...plan.edits]
        .sort((left, right) => right.startOffset - left.startOffset)
        .reduce((current, item) =>
            current.slice(0, item.startOffset) + item.newText + current.slice(item.endOffset), source);
}

test("la sangría deducida para el diagrama ignora el interior de los comentarios", () => {
    const source = ["/*", "nota", "*/", "Principal()", "    escribir 1"].join("\n");
    const edge = findEntity(source, entity =>
        entity.identity?.entityType === "edge" &&
        entity.identity.editable === true &&
        entity.identity.insertion?.containerId === "function_Principal/body" &&
        entity.identity.insertion.index === 1);
    const result = edit(source, createExampleInsertionIntent(
        selectDiagramInsertionFigure(createDiagramInsertionDraft(edge), "if")));

    assert.deepEqual(result.split("\n").slice(5, 7).map(line => /^ */u.exec(line)[0].length), [4, 8]);
    assert.doesNotThrow(() => parseSource(result));
});

test("borrar una estructura incluye los comentarios de su bloque aunque estén a la izquierda", () => {
    const source = [
        "Principal()",
        "    dato = 1",
        "    si dato > 0",
        "        escribir dato",
        "        /* comentario",
        "al inicio de la línea */",
        "        escribir 2",
        "    escribir 3"
    ].join("\n");

    assert.equal(edit(source, createDiagramNodeDeleteIntent(findNode(source, "if"))), [
        "Principal()",
        "    dato = 1",
        "    escribir 3"
    ].join("\n"));
});

test("borrar una instrucción quita completo el comentario que abre su línea", () => {
    const source = [
        "Principal()",
        "    escribir 1 /* abre",
        "   y cierra */",
        "    escribir 2"
    ].join("\n");
    const first = findNode(source, "write", node => node.identity.location?.startLine === 2 ||
        node.location?.startLine === 2);

    assert.equal(edit(source, createDiagramNodeDeleteIntent(first)), [
        "Principal()",
        "    escribir 2"
    ].join("\n"));
});

test("editar una instrucción conserva el comentario de varias líneas que abre su línea", () => {
    const source = [
        "Principal()",
        "    escribir 1 /* abre",
        "   y cierra */",
        "    escribir 2"
    ].join("\n");
    const first = findNode(source, "write", node => node.identity.location?.startLine === 2 ||
        node.location?.startLine === 2);
    const draft = updateDiagramNodeEditorDraft(createDiagramNodeEditorDraft(first), "expressions", "5");
    const result = edit(source, createDiagramNodeEditIntent(draft));

    assert.equal(result, [
        "Principal()",
        "    escribir 5 /* abre",
        "   y cierra */",
        "    escribir 2"
    ].join("\n"));
    assert.doesNotThrow(() => parseSource(result));
});

test("un comentario a la izquierda de su bloque sigue a la siguiente línea de código", () => {
    const source = [
        "Principal()",
        "    dato = 1",
        "    si dato > 0",
        "        escribir dato",
        "// nota en la columna 1 dentro del bloque",
        "/* bloque en la columna 1",
        "   también dentro */",
        "        escribir 2",
        "// esta nota acompaña a lo que sigue",
        "    escribir 3"
    ].join("\n");

    assert.equal(edit(source, createDiagramNodeDeleteIntent(findNode(source, "if"))), [
        "Principal()",
        "    dato = 1",
        "// esta nota acompaña a lo que sigue",
        "    escribir 3"
    ].join("\n"));
});

test("un comentario a la izquierda conserva el sino de su estructura", () => {
    const source = [
        "Principal()",
        "    dato = 1",
        "    si dato > 0",
        "        escribir 1",
        "// nota antes del sino",
        "    sino",
        "        escribir 2",
        "// nota dentro del sino",
        "        escribir 3",
        "    escribir 4"
    ].join("\n");

    assert.equal(edit(source, createDiagramNodeDeleteIntent(findNode(source, "if"))), [
        "Principal()",
        "    dato = 1",
        "    escribir 4"
    ].join("\n"));
});
