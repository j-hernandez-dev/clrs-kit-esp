import { createExampleInsertionIntent } from "./support/DiagramExamples.js";
import test from "node:test";
import assert from "node:assert/strict";

import {
    findBlockCommentContinuationLines,
    findCommentRanges,
    maskBlockComments
} from "../src/language/SourceComments.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import {
    analyzeTolerantSource,
    findCallContext,
    findFunctionCalls
} from "../src/language/intelligence/TolerantSourceAnalyzer.js";
import { indexLines, inferIndentationUnit, statementSubtreeEndOffset } from "../src/diagram/editing/DiagramTextLayout.js";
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
import { DiagramSourceEditService } from "../src/diagram/editing/DiagramSourceEditService.js";
import { DiagramService } from "../frontend/src/services/DiagramService.js";
import { DiagramDocumentProjection } from "../src/diagram/document/DiagramDocumentProjection.js";
import { createDiagramModelPacket, restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";

function ranges(source) {
    return findCommentRanges(source).map(comment => [
        comment.kind,
        source.slice(comment.startOffset, comment.endOffset),
        comment.terminated
    ]);
}

function format(source, options = {}) {
    return new CLRSFormatter().format(source, {
        ast: parseSource(source).ast,
        tabSize: 4,
        ...options
    });
}

function formatTwice(source, options) {
    const once = format(source, options);
    assert.equal(format(once, options), once, "El formato debe ser idempotente.");
    return once;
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
    const source = "x = 1 /* a\r\n * b */ // c\nF(/* G( */ 2)";
    const masked = maskBlockComments(source);

    assert.equal(masked.length, source.length);
    assert.equal(masked, "x = 1     \r\n        // c\nF(         2)");
    assert.equal(maskBlockComments("sin comentarios"), "sin comentarios");
});

test("identifica las líneas que continúan un comentario de bloque", () => {
    assert.deepEqual([...findBlockCommentContinuationLines([
        "x = 1",
        "/*",
        " * dos",
        "",
        " */ // fin",
        "y = 2 /* uno */",
        "z = 3 /* abre",
        "cierra */"
    ].join("\n"))], [3, 4, 5, 8]);
    assert.equal(findBlockCommentContinuationLines("/* a */\nb").size, 0);
});

// --- Formateador ------------------------------------------------------------

test("el formateador conserva los comentarios de bloque y alinea su interior", () => {
    const source = [
        "/*",
        " * Suma los elementos.",
        " */",
        "SUMA(A[])   /* firma */",
        "  s=0 // acumulador",
        "  /* comentario",
        "   * con asteriscos",
        "   */",
        "  para i=0 hasta Longitud(A)-1",
        "      s=s+A[i]   /* a */*2/* b *//2",
        "      escribir Maximo(/* x */ 1 , 2 /* y */)",
        "  retornar s   /* abre",
        "   y sigue */"
    ].join("\n");

    assert.equal(formatTwice(source), [
        "/*",
        " * Suma los elementos.",
        " */",
        "SUMA(A[])  /* firma */",
        "    s = 0  // acumulador",
        "    /* comentario",
        "     * con asteriscos",
        "     */",
        "    para i = 0 hasta Longitud(A) - 1",
        "        s = s + A[i] /* a */ * 2 /* b */ / 2",
        "        escribir Maximo(/* x */ 1, 2 /* y */)",
        "    retornar s  /* abre",
        "     y sigue */"
    ].join("\n"));
});

test("el interior se desplaza también hacia la izquierda y con tabulaciones", () => {
    const source = [
        "Principal()",
        "            /* muy adentro",
        "             * segunda",
        "  poca sangría */",
        "    escribir 1"
    ].join("\n");

    assert.equal(formatTwice(source), [
        "Principal()",
        "    /* muy adentro",
        "     * segunda",
        "poca sangría */",
        "    escribir 1"
    ].join("\n"));
    assert.equal(formatTwice([
        "Principal()",
        "  /* nota",
        "   * dos",
        "   */",
        "  escribir 1"
    ].join("\n"), { insertSpaces: false }), [
        "Principal()",
        "\t/* nota",
        "\t * dos",
        "\t */",
        "\tescribir 1"
    ].join("\n"));
});

test("el texto de los comentarios no cambia y las líneas vacías interiores se vacían", () => {
    const source = "Principal()\n  /*   espacios   \n\n     \n  fin   */  // y  más  \n  escribir 1\n";

    assert.equal(formatTwice(source),
        "Principal()\n    /*   espacios   \n\n\n    fin   */  // y  más  \n    escribir 1\n");
});

test("los comentarios de línea conservan su formato anterior", () => {
    assert.equal(formatTwice([
        "Principal()",
        "  // nota",
        "  x=1   // valor con /* dentro",
        "  escribir \"//no\"  // fin"
    ].join("\n")), [
        "Principal()",
        "    // nota",
        "    x = 1  // valor con /* dentro",
        "    escribir \"//no\"  // fin"
    ].join("\n"));
});

// --- Analizador tolerante ---------------------------------------------------

test("el análisis tolerante ignora firmas, asignaciones y llamadas comentadas", () => {
    const source = [
        "/*",
        "OCULTA(a, b)",
        "    oculta = 1",
        "*/",
        "VISIBLE(x)",
        "    y = x /* z = 2 */",
        "    retornar y",
        "Principal()",
        "    /* VISIBLE(9) */ total = VISIBLE(1)"
    ].join("\n");
    const analysis = analyzeTolerantSource(source);

    assert.deepEqual(analysis.functions.map(item => item.name), ["VISIBLE", "Principal"]);
    assert.deepEqual(analysis.functions[0].variables.map(item => item.name), ["y"]);
    // Las firmas también se registran como llamadas; ninguna sale del comentario.
    assert.deepEqual(findFunctionCalls(source).map(call => [call.name, call.nameLocation.line]), [
        ["VISIBLE", 5],
        ["Principal", 8],
        ["VISIBLE", 9]
    ]);
    assert.equal(findFunctionCalls(source).at(-1).nameLocation.column, 30);
});

test("la ayuda de firmas ignora paréntesis y comas dentro de comentarios de bloque", () => {
    const open = "valor = Maximo(1, /* Minimo(2, */ ";
    assert.deepEqual(findCallContext(open, { line: 1, column: open.length + 1 }), {
        name: "Maximo",
        activeParameter: 1
    });

    // Igual que con `//`: dentro del comentario sigue activa la llamada que
    // lo rodea, no la que aparece en su texto.
    const inside = "valor = Maximo(1, /* Minimo(2, ";
    assert.deepEqual(findCallContext(inside, { line: 1, column: inside.length + 1 }), {
        name: "Maximo",
        activeParameter: 1
    });
    const line = "valor = Maximo(1, // Minimo(2, ";
    assert.deepEqual(findCallContext(line, { line: 1, column: line.length + 1 }),
        findCallContext(inside, { line: 1, column: inside.length + 1 }));
});

// --- Edición desde el diagrama -----------------------------------------------

function buildDiagram(source) {
    const result = new DiagramService().buildFromSource(source);
    assert.equal(result.ok, true);
    return restoreDiagramModel(JSON.parse(JSON.stringify(createDiagramModelPacket(result.value.diagram))));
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
    const plan = new DiagramSourceEditService().planFromProjection(
        new DiagramDocumentProjection().read(session),
        { expectedDocumentVersion: 1, intent }
    );

    return [...plan.edits]
        .sort((left, right) => right.startOffset - left.startOffset)
        .reduce((current, item) =>
            current.slice(0, item.startOffset) + item.newText + current.slice(item.endOffset), source);
}

test("la sangría deducida para el diagrama ignora el interior de los comentarios", () => {
    const source = ["/*", " * nota", " */", "Principal()", "    escribir 1"].join("\n");

    assert.equal(inferIndentationUnit(source, ""), "    ");

    const edge = findEntity(source, entity =>
        entity.identity?.entityType === "edge" &&
        entity.identity.editable === true &&
        entity.identity.insertion?.containerId === "function_Principal/body" &&
        entity.identity.insertion.index === 1);
    const result = edit(source, createExampleInsertionIntent(
        selectDiagramInsertionFigure(createDiagramInsertionDraft(edge), "write")));

    assert.match(result.split("\n")[5], /^ {4}escribir /u);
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
        "    escribir 5  /* abre",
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
    const lines = indexLines(source);
    const [principal] = parseSource(source).ast.statements;
    const condition = principal.body.statements[1];
    const end = statementSubtreeEndOffset(source, lines, condition);

    assert.equal(source.slice(end).split("\n")[0], "// esta nota acompaña a lo que sigue");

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

test("un comentario al comienzo de la línea no cambia la sangría de una función", () => {
    const source = "/* nota */ Sumar(a, b)\n    retornar a\n/* fin */ Otra()\n    escribir 1\n";
    const functions = analyzeTolerantSource(source).functions;

    assert.equal(parseSource(source).ast.statements.length, 2);
    assert.deepEqual(
        functions.map(({ name, location }) => [name, location.startLine, location.startColumn, location.endLine]),
        [["Sumar", 1, 12, 2], ["Otra", 3, 11, 4]]
    );
});
