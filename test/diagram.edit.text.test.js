import assert from "node:assert/strict";
import test from "node:test";

import {
    createDiagramDeclarationDraft, createDiagramDeclarationIntent, updateDiagramDeclarationDraft
} from "../frontend/src/editor/DiagramDeclarationEditorModel.js";
import {
    createDiagramInsertionDraft, selectDiagramInsertionFigure
} from "../frontend/src/editor/DiagramInsertionEditorModel.js";
import {
    createDiagramNodeDeleteIntent, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { DiagramSourceEditService } from "../src/diagram/editing/DiagramSourceEditService.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { createTargetLocator } from "../src/requirements/LinkTargets.js";
import { applyIntent, openDiagram } from "./support/DiagramEditContrast.js";
import { createExampleInsertionIntent } from "./support/DiagramExamples.js";

/** Qué escribe en el código cada edición del diagrama. */

const text = (...lines) => lines.join("\n");

function find(model, matches) {
    const entity = getDiagramEntities(model).find(({ label, identity }) => identity.editable && matches(identity, label));

    assert.ok(entity, "No está esa figura.");

    return entity;
}

/** Cambia los campos de la figura con ese texto. */
function update(source, label, values, options) {
    const { capture, model } = openDiagram(source, options);
    const node = find(model, (identity, item) => item === label && !identity.readOnly);
    const draft = Object.entries(values).reduce((current, [name, value]) =>
        updateDiagramNodeEditorDraft(current, name, value), createDiagramNodeEditorDraft(node));

    return applyIntent(source, capture, createDiagramNodeEditIntent(draft));
}

function remove(source, label, options) {
    const { capture, model } = openDiagram(source, options);

    return applyIntent(source, capture, createDiagramNodeDeleteIntent(find(model, (_, item) => item === label)));
}

function insert(source, containerId, index, figure = "write", options = undefined) {
    const { capture, model } = openDiagram(source, options);
    const edge = find(model, ({ insertion }) => insertion?.containerId === containerId && insertion.index === index);

    return applyIntent(source, capture, createExampleInsertionIntent(selectDiagramInsertionFigure(createDiagramInsertionDraft(edge), figure)));
}

function createFunction(source, identifier = "Nueva") {
    const intent = createDiagramDeclarationIntent(updateDiagramDeclarationDraft(createDiagramDeclarationDraft(), "identifier", identifier));

    return applyIntent(source, openDiagram(source).capture, intent);
}

const errorsOf = source => new LanguageDiagnosticsService().analyze(source).diagnostics.map(({ message }) => message);

// Editar -------------------------------------------------------------------------------------

test("editar un campo deja como estaban los demás, el formato y los comentarios", () => {
    for (const [source, label, values, expected] of [
        ["x=1  // nota", "x = 1", { expression: "2" }, "x=2  // nota"],
        ["x = 1 /* a */", "x = 1", { target: "total" }, "total = 1 /* a */"],
        ["escribir 1, 2 // dos", "Salida 1, 2", { expressions: "3" }, "escribir 3 // dos"],
        ["leer  a, b // dos", "Entrada a, b", { variables: "a" }, "leer  a // dos"],
        ["F( )  // nada", "F()", { arguments: "1, 2" }, "F(1, 2)  // nada"],
        ["F(1, // uno\n  2) // dos", "F(1, 2)", { identifier: "G" }, "G(1, // uno\n  2) // dos"],
        ["F(1,\n  2) // dos", "F(1, 2)", { arguments: "" }, "F() // dos"],
        ["si x > 1 // caso\n    x = 1", "x > 1", { condition: "x > 2" }, "si x > 2 // caso\n    x = 1"],
        ["mientras (x > 1\n    y x < 9) // rango\n    x = 1", "(x > 1 y x < 9)", { condition: "x < 9" }, "mientras x < 9 // rango\n    x = 1"],
        ["F(a, b) // suma\n    retornar a", "F(a, b)", { parameters: "a" }, "F(a) // suma\n    retornar a"]
    ]) {
        assert.equal(update(source, label, values), expected);
    }
});

test("el paso de un ciclo se agrega, se cambia y se quita sin tocar su límite", () => {
    const loop = header => `${header}\n    escribir i`;

    assert.equal(update(loop("para i = 1 hasta n // sube"), "Para i = 1 hasta n", { step: "2" }), loop("para i = 1 hasta n paso 2 // sube"));
    assert.equal(update(loop("para i = 1 hasta n paso 2 // sube"), "Para i = 1 hasta n paso 2", { step: "3" }), loop("para i = 1 hasta n paso 3 // sube"));
    assert.equal(update(loop("para i = 1 hasta n /* fin */ paso (2) // sube"), "Para i = 1 hasta n paso (2)", { step: "" }), loop("para i = 1 hasta n /* fin */ // sube"));
    assert.equal(update(loop("para i = 1 hasta n paso pasos // paso"), "Para i = 1 hasta n paso pasos", { step: "" }), loop("para i = 1 hasta n // paso"));
});

test("un arreglo de varias líneas sólo se rehace si se cambia él", () => {
    const source = text("datos = [", "    1, // uno", "    [2, 3]", "]  // tabla", "escribir datos");

    assert.equal(update(source, "datos = [1, [2, 3]]", { target: "tabla" }), source.replace("datos = [", "tabla = ["));
    assert.equal(update(source, "datos = [1, [2, 3]]", { expression: "[4]" }), text("datos = [4]  // tabla", "escribir datos"));
});

test("un número se ve y se conserva como se escribió", () => {
    const source = "escala = 1e3 + 0.10 * 12345678901234567890";

    assert.equal(update(source, source, { target: "k" }), source.replace("escala", "k"));
    // En un fragmento las posiciones son las suyas, no las del archivo.
    assert.equal(find(openDiagram("    x = 1.50", { origin: { startLine: 9, startColumn: 1 }, surroundings: { before: "", after: "" } }).model,
        ({ figure }) => figure === "assignment").label, "x = 1.50");
});

test("aceptar sin cambiar nada no escribe, aunque el campo sea más largo de lo que admite uno nuevo", () => {
    const source = `datos = [${Array.from({ length: 1500 }, (_, index) => index).join(", ")}]`;
    const { capture, model } = openDiagram(source);
    const draft = createDiagramNodeEditorDraft(find(model, ({ figure }) => figure === "assignment"));
    const plan = intent => new DiagramSourceEditService().planFromProjection(capture, { expectedDocumentVersion: 1, intent });

    assert.deepEqual(plan(createDiagramNodeEditIntent(draft)).edits, []);
    assert.equal(plan(createDiagramNodeEditIntent(updateDiagramNodeEditorDraft(draft, "target", "tabla"))).edits[0].newText, "tabla");
    assert.throws(() => plan(createDiagramNodeEditIntent(updateDiagramNodeEditorDraft(draft, "expression", draft.values.expression + " + 1"))),
        error => error.publicMessage === "El campo «Expresión» es demasiado largo.");
});

test("cambiar el nombre de una función por el de otra dice cuál ya existe, también con otro error pendiente", () => {
    const source = text("F()", "    retornar 1", "", "G(a)", "    retornar 2", "", "G(b)", "    retornar 3");

    assert.throws(() => update(source, "F()", { identifier: "G" }), error => /Ya existe una función llamada «G»/u.test(error.message));
    // Con dos funciones iguales, las demás se siguen pudiendo editar.
    assert.equal(update(source, "F()", { parameters: "x" }), source.replace("F()", "F(x)"));
    assert.equal(update(source, "G(b)", { identifier: "H" }), source.replace("G(b)", "H(b)"));
});

// Insertar --------------------------------------------------------------------------------------

test("lo que se inserta va junto a la instrucción anterior, también si ocupa varias líneas", () => {
    const source = text("F()", "    x = [1,", "         2", "    ]  // tabla", "", "    // Suma", "    retornar x", "", "G()", "    y1 = 1", "", "// Final", "Principal()", "    F()");

    assert.equal(insert(source, "function_F/body", 1), source.replace("  // tabla", "  // tabla\n    escribir resultado"));
    assert.equal(insert(source, "function_G/body", 1), source.replace("    y1 = 1", "    y1 = 1\n    escribir resultado"));
    assert.equal(insert(source, "function_Principal/body", 1), source + "\n    escribir resultado");
});

test("insertar al principio no separa un comentario de la instrucción que describe", () => {
    const source = text("F()", "    // Entrada: nada", "", "    // Prepara", "    x = 1", "    retornar x");

    assert.equal(insert(source, "function_F/body", 0), source.replace("    // Prepara", "    escribir resultado\n    // Prepara"));
});

test("una estructura insertada no deja el programa con errores", () => {
    const source = text("Principal()", "    x = 1", "    escribir x");

    for (const [figure, values] of [["if", { condition: "x > 0" }], ["while", { condition: "x < 3" }], ["for-to", { variable: "i", initialValue: "1", finalValue: "3" }]]) {
        const { capture, model } = openDiagram(source);
        const edge = find(model, ({ insertion }) => insertion?.containerId === "function_Principal/body" && insertion.index === 1);
        const draft = selectDiagramInsertionFigure(createDiagramInsertionDraft(edge), figure);
        const result = applyIntent(source, capture, createExampleInsertionIntent({ ...draft, values: { ...draft.values, ...values } }));

        assert.deepEqual(errorsOf(result), [], result);
    }
});

test("la primera instrucción va antes de las funciones, y en un documento vacío, donde haya sitio", () => {
    const functions = text("// Duplica", "F(a)", "    retornar a * 2", "");

    for (const [source, containerId, expected] of [
        ["", "__main__/body", "escribir resultado\n"],
        ["// Autor\n", "__main__/body", "// Autor\n\nescribir resultado\n"],
        [functions, "top_level/body", `escribir resultado\n\n${functions}`],
        [`incluir "clrs.lib.std"\n${functions}`, "top_level/body", `incluir "clrs.lib.std"\nescribir resultado\n\n${functions}`]
    ]) {
        assert.equal(insert(source, containerId, 0), expected);
    }
});

test("escribir en Fin agrega el retorno, y vaciarlo lo devuelve a Fin", () => {
    const source = text("F(a)", "    a = a + 1", "", "G()", "    F(1)");
    const complete = source.replace("a + 1", "a + 1\n    retornar a");
    const end = find(openDiagram(source).model, ({ scopeId, materialization }) => scopeId === "function_F" && materialization != null);

    assert.deepEqual([end.label, end.identity.deletable, end.identity.materialization.kind], ["Fin", false, "implicit-return"]);
    assert.equal(update(source, "Fin", { expression: "a" }), complete);
    assert.equal(update(complete, "Retornar a", { expression: "" }), source);
});

// Eliminar ----------------------------------------------------------------------------------------

test("el retorno que cierra una función no se puede eliminar; los demás, sí", () => {
    for (const [expected, ...lines] of [
        [[true, false], "F(a)", "    retornar a", "    escribir a", "    retornar 0"],
        [[true, false], "F(a)", "    si a", "        retornar 1", "    sino", "        retornar 2"],
        // Declarar otra función al final no cambia cuál es el último.
        [[true, false, false], "F(a)", "    si a", "        retornar 1", "    retornar 2", "    G()", "        retornar 3"],
        [[true], "F(a)", "    si a", "        retornar 1"]
    ]) {
        const returns = getDiagramEntities(openDiagram(text(...lines)).model)
            .filter(({ identity }) => identity.figure === "return" && identity.materialization == null)
            .toSorted((left, right) => left.location.startLine - right.location.startLine);

        assert.deepEqual(returns.map(({ identity }) => identity.deletable), expected, lines.join("\n"));
    }
});

test("eliminar un sino si dentro de un sino no se lleva el sino entero", () => {
    const source = text("si a == 1", "    escribir 1", "sino", "    si a == 2", "        escribir 2", "    sino si a == 3", "        escribir 3", "    sino", "        escribir 4");

    assert.equal(remove(source, "a == 3"), source.replace("    sino si a == 3\n        escribir 3\n", ""));
    assert.equal(remove(source, "a == 2"), text("si a == 1", "    escribir 1", ""));
});

test("se elimina entera una instrucción de varias líneas y un sino con comentario", () => {
    assert.equal(remove(text("x = 1", "datos = [", "    1,", "    2", "]  // tabla", "escribir x"), "datos = [1, 2]"), text("x = 1", "escribir x"));
    assert.equal(remove(text("si a", "    escribir 1", "sino  // si no", "    escribir 2", "escribir 3"), "Salida 2"), text("si a", "    escribir 1", "escribir 3"));
});

test("al quitar el único retorno quedan los comentarios y la función sigue siéndolo", () => {
    const source = text("F(a)  // identidad", "    // Devuelve lo mismo", "    retornar [a,", "        a]", "", "G()", "    retornar 1");
    const result = update(source, "Retornar [a, a]", { expression: "" });

    assert.equal(result, text("F(a)  // identidad", "    // Subproceso sin instrucciones", "    // Devuelve lo mismo", "", "G()", "    retornar 1"));
    assert.equal(insert(result, "function_F/body", 0), result.replace("// Subproceso sin instrucciones", "escribir resultado"));

    // El encabezado puede ocupar varias líneas, con sus parámetros o con un comentario.
    for (const header of ["F(a)  /* uno", "F(a, // uno\n  b)  /* dos"]) {
        const empty = update(text(header, "sigue */", "    retornar a"), "Retornar a", { expression: "" });

        assert.equal(empty, text(header, "sigue */", "    // Subproceso sin instrucciones"));
        assert.equal(insert(empty, "function_F/body", 0), text(header, "sigue */", "    escribir resultado"));
    }
});

// Crear funciones -------------------------------------------------------------------------------------

test("una función nueva no se queda con el comentario de Principal", () => {
    const source = text("F()", "    retornar 1", "", "/* #implementa RF-1 */", "", "Principal()", "    F()", "");
    const result = createFunction(source);

    assert.equal(result, source.replace("    retornar 1\n", "    retornar 1\n\nNueva()\n    retornar 0\n"));
    assert.equal(createTargetLocator(result)(result.indexOf("*/") + 2).functionName, "Principal");
});

test("una función nueva queda separada de lo que la rodea y conserva el final del archivo", () => {
    const created = "Nueva()\n    retornar 0";

    for (const [source, expected] of [
        ["Principal()\n    x = 1\n", `${created}\n\nPrincipal()\n    x = 1\n`],
        ["incluir \"clrs.lib.std\"\nPrincipal()\n    x = 1\n", `incluir "clrs.lib.std"\n\n${created}\n\nPrincipal()\n    x = 1\n`],
        ["// Autor\n\n// Inicio\nPrincipal()\n    x = 1", `// Autor\n\n${created}\n\n// Inicio\nPrincipal()\n    x = 1`],
        ["F()\n  retornar 1\nPrincipal()\n  F()\n", "F()\n  retornar 1\n\nNueva()\n  retornar 0\n\nPrincipal()\n  F()\n"],
        ["F()\n    retornar 1\n", `F()\n    retornar 1\n\n${created}\n`],
        ["incluir \"clrs.lib.std\"\r\n", "incluir \"clrs.lib.std\"\r\n\r\nNueva()\r\n    retornar 0\r\n"]
    ]) {
        assert.equal(createFunction(source), expected);
    }
});

// Lo que no se admite -------------------------------------------------------------------------------------

test("el Host comprueba en su propio modelo todo lo que dice la vista", () => {
    const source = text("Principal(n)", "    x = 1", "    si x > 0", "        escribir x", "    escribir 2");
    const { capture, model } = openDiagram(source);
    const plan = intent => new DiagramSourceEditService().planFromProjection(capture, { expectedDocumentVersion: 1, intent });
    const rejects = (intent, reason) => assert.throws(() => plan(intent), { code: `CLRS_DIAGRAM_EDIT_${reason}` }, JSON.stringify(intent));
    const change = createDiagramNodeEditIntent(createDiagramNodeEditorDraft(find(model, (_, label) => label === "x = 1")));
    const removal = createDiagramNodeDeleteIntent(find(model, (_, label) => label === "x > 0"));
    const insertion = createExampleInsertionIntent(createDiagramInsertionDraft(
        find(model, item => item.insertion?.containerId === "function_Principal/body" && item.insertion.index === 1)));

    assert.deepEqual([change, removal, insertion].map(intent => plan(intent).operation), ["update-node", "delete-node", "insert-node"]);

    for (const other of [
        { nodeId: "N99" }, { figure: "read", values: { variables: "x" } }, { identityId: "node:function_Principal/body/statement:9" },
        { source: { ...change.source, location: { ...change.source.location, startLine: 3 } } }, { context: { ...change.context, statementIndex: 2 } }
    ]) { rejects({ ...change, ...other }, "ENTITY_NOT_FOUND"); }

    for (const other of [
        { insertion: { ...insertion.insertion, index: 99 } }, { insertion: { ...insertion.insertion, containerId: "function_Otra/body" } },
        { insertion: { ...insertion.insertion, extra: 1 } }, { relation: "branch" }
    ]) { rejects({ ...insertion, ...other }, "INSERTION_NOT_FOUND"); }

    for (const confirmation of [null, { acknowledged: false, impact: "control-block" }, { acknowledged: true, impact: "statement" }]) {
        rejects({ ...removal, confirmation }, "INVALID_INTENT");
    }

    rejects({ ...change, values: { target: "x" } }, "INVALID_INTENT");
    rejects({ ...change, values: { target: "x", expression: "1\nescribir 3" } }, "INVALID_VALUE");
    rejects({ ...change, values: { target: " ", expression: "1" } }, "INVALID_VALUE");

    // La llamada automática a Principal se consulta, aunque la vista diga otra cosa.
    const draft = createDiagramNodeEditorDraft(getDiagramEntities(model).find(({ identity }) => identity.readOnly));

    rejects(createDiagramNodeEditIntent({ ...draft, readOnly: false, values: { ...draft.values, arguments: "1" } }), "READ_ONLY");
});

test("un comentario escrito en un campo no alcanza a lo que va detrás", () => {
    const source = text("x = 1", "escribir x", "/* fin */", "para i = 1 hasta 3 paso 2", "    F(i)");
    const loop = "Para i = 1 hasta 3 paso 2";

    // Cerrado, o al final de su línea, es un comentario más.
    for (const expression of ["5 /* cinco */", "5 // cinco", "\"/*\" + \"//\""]) {
        assert.equal(update(source, "x = 1", { expression }), source.replace("x = 1", `x = ${expression}`));
    }
    assert.equal(update(source, loop, { finalValue: "4 // cuatro", step: "" }), source.replace("3 paso 2", "4 // cuatro"));

    for (const [label, values, field] of [
        ["x = 1", { expression: "5 /*" }, "Expresión"], ["x = 1", { target: "y = 5 //" }, "Variable"],
        [loop, { finalValue: "4 // cuatro" }, "Límite"], ["F(i)", { arguments: "1 // uno" }, "Argumentos"], ["F(i)", { identifier: "G /*" }, "Identificador"]
    ]) {
        assert.throws(() => update(source, label, values), { message: `El campo «${field}» tiene un comentario que dejaría sin efecto lo que va detrás.` });
    }
});

test("un texto que declara otra función o cambia de ámbito no se escribe", () => {
    const source = text("F(a)", "    retornar a", "", "Principal()", "    F(1)");

    assert.equal(update(source, "F(a)", { parameters: "a, B[] /* dos */" }), source.replace("F(a)", "F(a, B[] /* dos */)"));
    assert.throws(() => update(source, "F(a)", { identifier: "G /* x */" }), ({ code, diagnostics }) =>
        code === "CLRS_DIAGRAM_EDIT_INVALID_RESULT" && /cambiaría la declaración/u.test(diagnostics[0].message));
    assert.throws(() => update(source, "F(a)", { parameters: "a, a b" }), error => /no fue aplicado/u.test(error.message));
    assert.throws(() => insert(source, "top_level/body", 0, "return"), /Unsupported insertion figure: return/u);
});

// Una parte del programa ---------------------------------------------------------------------------------

test("un ciclo o un condicional de una función se dibujan y se editan con su sangría", () => {
    const fragment = text("    si x > 1 // caso", "        x = 2", "    sino", "        x = 3");
    const options = { origin: { startLine: 3, startColumn: 1 }, surroundings: { before: "F(x)\n    x = 1\n", after: "\n    retornar x\n" } };
    const { model } = openDiagram(fragment, options);

    assert.equal(find(model, ({ figure }) => figure === "if").location.startLine, 3);
    assert.equal(update(fragment, "x = 3", { expression: "4" }, options), fragment.replace("x = 3", "x = 4"));
    assert.equal(insert(fragment, "__main__/body", 1, "write", options), `${fragment}\n    escribir resultado`);
    assert.throws(() => openDiagram(text("    x = 1", "  y1 = 2"), options), /se esperaba un nivel abierto de 4 columnas/u);
});

test("desde el diagrama de una parte no se deja un bloque del archivo sin instrucciones", () => {
    const options = { origin: { startLine: 2, startColumn: 1 }, surroundings: { before: "si a\n", after: "\nescribir 2\n" } };

    assert.throws(() => remove("    escribir 1  // uno", "Salida 1", options), { code: "CLRS_DIAGRAM_EDIT_EMPTY_BLOCK" });
    // Si el archivo ya estaba roto, no es esa edición la que lo rompe.
    assert.equal(remove("    escribir 1", "Salida 1", { ...options, surroundings: { before: "si\n", after: "" } }), "");
});

test("un fragmento con líneas a medias se consulta y se edita, pero no se inserta ni se elimina", () => {
    const options = { origin: { startLine: 1, startColumn: 5 }, surroundings: { before: "x = ", after: "" } };

    assert.equal(update("F(1)", "F(1)", { arguments: "2" }, options), "F(2)");
    assert.throws(() => remove("F(1)", "F(1)", options), { code: "CLRS_DIAGRAM_EDIT_UNSAFE_SCOPE" });
    assert.throws(() => insert("F(1)", "__main__/body", 1, "write", options), { code: "CLRS_DIAGRAM_EDIT_UNSAFE_SCOPE" });
});
