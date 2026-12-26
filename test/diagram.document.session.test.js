import assert from "node:assert/strict";
import test from "node:test";

import { DiagramDocumentSession } from "../extension/adapters/DiagramDocumentSession.js";
import {
    createDiagramInsertionDraft, createDiagramInsertionIntent, selectDiagramInsertionFigure, updateDiagramInsertionDraft
} from "../frontend/src/editor/DiagramInsertionEditorModel.js";
import {
    createDiagramNodeDeleteIntent, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { DiagramService } from "../frontend/src/services/DiagramService.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import { DIAGRAM_EXAMPLES } from "./support/DiagramExamples.js";
import { EditorDouble, openDiagrammer } from "./support/EditorDouble.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/** El enlace del diagrama con su documento de VS Code: qué parte dibuja y cómo lo sigue. */

const MAIN = "C:/p/main.clrs";
const PROGRAM = "Principal()\n    x = 1\n    escribir x\n";

const createSession = (source, selection) =>
    new DiagramDocumentSession(new EditorDouble({}).vscode, new EditorDouble({ [MAIN]: source }).show(MAIN, selection));

// La parte elegida ------------------------------------------------------------------------------------

test("elegir un ciclo desde su primera letra es elegir sus líneas, con su sangría y su comentario", () => {
    const source = "F(n)\n    para i = 1 hasta n\n        escribir i  // uno\n    retornar n\n";
    const fragment = "    para i = 1 hasta n\n        escribir i  // uno";

    for (const [start, end] of [
        ["para", "escribir i"], ["    para", "// uno"], ["\n    para", "// uno\n"], ["    para", "// uno\n   "], ["ra i", "escribir i"]
    ]) {
        const session = createSession(source, [source.indexOf(start), source.indexOf(end) + end.length]);
        const isWhole = start !== "ra i";

        assert.equal(session.isWholeDocument(), false);
        assert.equal(session.isAligned(), isWhole);
        if (!isWhole) { continue; }
        assert.equal(session.getSource(), fragment);
        assert.deepEqual(session.getSourceOrigin(), { startLine: 2, startColumn: 1 });
        assert.deepEqual(session.getSurroundings(), { before: "F(n)\n", after: "\n    retornar n\n" });
    }

    // Lo que sigue en la última línea quedaría fuera.
    assert.equal(createSession("x = 1 + 2", [0, 5]).isAligned(), false);
    assert.equal(createSession(source, [3, 3]).isWholeDocument(), true);
});

test("la parte elegida sigue en su sitio al escribir antes, dentro y después de ella", () => {
    const random = createRandom(7);

    for (let round = 0; round < 60; round += 1) {
        const editor = new EditorDouble({ [MAIN]: "a = 1\nb = 2\nc = 3\nd = 4\ne = 5\n" });
        const session = new DiagramDocumentSession(editor.vscode, editor.show(MAIN, [6, 17]));
        const follow = editor.vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => session.updateDocument(document, contentChanges));

        for (let change = 0; change < 6; change += 1) {
            const { text } = editor.documents.get(MAIN);
            const { before, after } = session.getSurroundings();
            const inside = session.getSource();
            const place = pick(random, ["antes", "dentro", "después"]);
            const [from, to] = place === "antes" ? [0, before.length - 1] : place === "dentro"
                ? [before.length + 1, before.length + inside.length - 1] : [text.length - after.length + 1, text.length];
            const start = from + Math.floor(random() * Math.max(0, to - from + 1));
            const end = Math.min(to, start + Math.floor(random() * 4));
            const written = pick(random, ["", "x", "\n// n\n"]);

            if (from > to || end < start) { continue; }
            editor.type(MAIN, start, end, written);
            assert.equal(session.getSource(), place === "dentro"
                ? inside.slice(0, start - before.length) + written + inside.slice(end - before.length) : inside, place);
        }

        follow.dispose();
    }
});

// El documento -------------------------------------------------------------------------------------------

test("guardar no es un cambio, y reabrir sólo lo es si el documento es otro", () => {
    const editor = new EditorDouble({ [MAIN]: PROGRAM });
    const session = new DiagramDocumentSession(editor.vscode, editor.show(MAIN));
    const { document } = session;

    assert.equal(session.updateDocument(document), null);
    document.version = 2;
    assert.deepEqual(session.updateDocument(document), { isReopened: false });

    editor.close(MAIN);
    // Con el mismo texto y la misma versión no hay nada que volver a dibujar.
    const same = Object.assign(editor.open(MAIN), { version: 2 });

    assert.equal(session.updateDocument(same), null);
    assert.equal(session.document, same);

    editor.close(MAIN);
    assert.deepEqual(session.updateDocument(editor.open(MAIN)), { isReopened: true });
    assert.equal(session.updateDocument({ ...document, uri: { toString: () => "file:///otro.clrs" } }), null);
});

/** El panel abierto sobre un programa. */
async function open(source = PROGRAM, options = {}) {
    const editor = new EditorDouble({ [MAIN]: source });

    editor.show(MAIN);

    const view = openDiagrammer(editor, options);

    await view.settle();
    const count = message => { let sent = 0; const post = view.controller.panel.postMessage; view.controller.panel.postMessage = value => { sent += value.type === message; return post(value); }; return () => sent; };

    return { editor, view, count, text: () => editor.documents.get(MAIN)?.text, change(expression) {
        const node = getDiagramEntities(view.store.getState().model).find(({ identity }) => identity.figure === "assignment");

        return view.bridge.requestDiagramEdit(createDiagramNodeEditIntent(
            updateDiagramNodeEditorDraft(createDiagramNodeEditorDraft(node), "expression", expression)), view.store.getState().version);
    } };
}

const labelsOf = model => getDiagramEntities(model).map(({ label }) => label ?? "");

test("al guardar no se vuelve a enviar el diagrama", async () => {
    const { editor, count } = await open();
    const sent = count("diagram-model");

    editor.save(MAIN);
    assert.equal(sent(), 0);
    editor.type(MAIN, 0, 0, "// nota\n");
    assert.equal(sent(), 1);
});

test("con el archivo cerrado, editar lo vuelve a abrir y el formulario recibe su respuesta", async () => {
    const { editor, view, change, text } = await open();

    editor.save(MAIN);
    editor.close(MAIN);
    const request = change("2");
    await view.settle();

    assert.equal(view.results.get(request).ok, true);
    assert.equal(text(), PROGRAM.replace("x = 1", "x = 2"));
    assert.ok(labelsOf(view.store.getState().model).includes("x = 2"));
});

test("«Ir» muestra el archivo aunque se haya cerrado", async () => {
    const { editor, view } = await open();

    editor.close(MAIN);
    view.bridge.navigateToLocation({ startLine: 2, startColumn: 5, endLine: 2, endColumn: 9 });
    await view.settle();
    assert.deepEqual(editor.vscode.window.activeTextEditor.selection.start, { line: 1, character: 4 });
    assert.deepEqual(view.failures, []);
});

test("si el archivo ya no existe, se dice, y una edición no se queda esperando", async () => {
    const { editor, view, change } = await open();

    editor.close(MAIN);
    delete editor.disk[MAIN];
    const request = change("2");
    await view.settle();

    assert.equal(view.results.get(request).ok, false);
    assert.match(view.results.get(request).error, /No se pudo abrir «main\.clrs»/u);
    view.bridge.requestDocumentSave();
    await view.settle();
    assert.equal(view.failures.length, 2);
});

test("una vista que se recarga con el archivo borrado lo dice, en vez de seguir cargando", async () => {
    const { editor, view } = await open();

    editor.close(MAIN);
    delete editor.disk[MAIN];
    // La vista empieza de cero, como al llevar el panel a otra ventana.
    view.store.startDocument();
    view.bridge.notifyReady();
    await view.settle();

    const { status, model, errors } = view.store.getState();

    assert.deepEqual([status, model], ["error", null]);
    assert.match(errors[0].message, /No se pudo abrir «main\.clrs»/u);
});

test("un archivo que cambió mientras estaba cerrado se ve como está, aunque su versión sea menor", async () => {
    const { editor, view, change, text } = await open();

    for (const value of ["2", "3", "4"]) { editor.type(MAIN, 20, 21, value); }
    assert.equal(view.store.getState().version, 4);

    editor.close(MAIN);
    editor.disk[MAIN] = PROGRAM.replace("x = 1", "x = 50");
    const request = change("9");
    await view.settle();
    // La figura era de otro texto: no se cambia nada y se enseña el actual.
    assert.equal(text(), editor.disk[MAIN]);
    assert.equal(view.results.has(request), false);
    assert.equal(view.store.getState().version, 1);
    assert.ok(labelsOf(view.store.getState().model).includes("x = 50"));

    editor.type(MAIN, 20, 22, "51");
    assert.ok(labelsOf(view.store.getState().model).includes("x = 51"));
});

test("un rechazo llega al formulario con su causa, y el aviso de VS Code también la da", async () => {
    const { view, change } = await open();
    const request = change("1 +");

    await view.settle();
    assert.match(view.results.get(request).error, /no fue aplicado\. Después de «\+» se esperaba una expresión/u);
    assert.equal(view.failures.length, 1);
});

test("si VS Code no aplica la edición, no se culpa al documento", async () => {
    const { view, change } = await open(PROGRAM, { host: { applySourceEdits: async () => false } });
    const request = change("2");

    await view.settle();
    assert.equal(view.results.get(request).code, "CLRS_DIAGRAM_EDIT_APPLY_FAILED");
});

test("«Guardar como» sigue en el mismo panel, con el archivo nuevo", async () => {
    const other = "C:/p/copia.clrs";
    const { editor, view } = await open(PROGRAM, { host: { async saveDocument(document) {
        editor.disk[other] = document.getSource();
        document.updateDocument(document.document);
        Object.assign(document, { document: editor.open(other), documentUri: editor.open(other).uri.toString(), filePath: other, fileName: "copia.clrs" });

        return true;
    } } });
    const previous = view.store.getState().bindingId;

    view.bridge.requestDocumentSave();
    await view.settle();
    assert.equal(view.panels, 1);
    assert.equal(view.title, "Diagrama - copia.clrs");
    assert.ok(view.store.getState().bindingId > previous);

    editor.type(other, 20, 21, "7");
    assert.ok(labelsOf(view.store.getState().model).includes("x = 7"));
});

// Todo a la vez ----------------------------------------------------------------------------------------------

const TEXTS = [
    PROGRAM,
    "F(x)\n    si x > 1\n        retornar 2\n    retornar x\n\nPrincipal()\n    x = F(3)\n    para i = 1 hasta 3\n        escribir i\n",
    "incluir \"./util.clrs\"\nPrincipal()\n    x = Doble(1)\n    escribir x\n",
    "x = 1\nmientras x < 3\n    x = x + 1\n",
    "Principal()\n    x = \n",
    ""
];

/** Una edición cualquiera de las que ofrece el dibujo que se ve. */
function chooseIntent(random, model) {
    const { label, identity, ...entity } = pick(random, getDiagramEntities(model)
        .filter(({ identity }) => identity.editable && !identity.readOnly && !identity.materialization && identity.figure !== "function-declaration")
        .map(item => ({ item, label: item.label, identity: item.identity }))) ?? {};

    if (identity == null) { return null; }

    const values = (draft, update) => draft.fields.reduce((current, { name }) =>
        update(current, name, DIAGRAM_EXAMPLES[current.figure][name] ?? ""), draft);

    if (identity.entityType === "edge") {
        const draft = createDiagramInsertionDraft(entity.item);

        return createDiagramInsertionIntent(values(selectDiagramInsertionFigure(draft, pick(random, draft.choices).figure), updateDiagramInsertionDraft));
    }

    return random() < 0.4 && identity.deletable
        ? createDiagramNodeDeleteIntent(entity.item)
        : createDiagramNodeEditIntent(values(createDiagramNodeEditorDraft(entity.item), updateDiagramNodeEditorDraft));
}

test("pase lo que pase con el archivo, la vista acaba enseñando su texto y toda edición tiene respuesta", async () => {
    for (let seed = 1; seed <= 25; seed += 1) {
        const random = createRandom(seed);
        const editor = new EditorDouble({ [MAIN]: pick(random, TEXTS.slice(0, 4)), "C:/p/util.clrs": "Doble(a)\n    retornar a * 2\n" });
        const steps = [];

        editor.show(MAIN);
        const view = openDiagrammer(editor);
        await view.settle();

        for (let step = 0; step < 30; step += 1) {
            const { filePath: file } = view.controller.document;
            const document = editor.documents.get(file);
            const { model, status, version, bindingId } = view.store.getState();
            const action = random();
            let request = null;

            if (action < 0.3 && document) {
                steps.push("escribir");
                if (random() < 0.5) { editor.type(file, 0, document.text.length, pick(random, TEXTS)); }
                else { const at = Math.floor(random() * document.text.length); editor.type(file, at, at, pick(random, ["\n", " ", "x", "// n"])); }
            } else if (action < 0.65) {
                const intent = status === "error" || model == null ? null : chooseIntent(random, model);

                if (intent == null) { continue; }
                steps.push(`${intent.operation} ${intent.figure}`);
                request = view.bridge.requestDiagramEdit(intent, version);
                if (random() < 0.2 && document) { steps.push("y a la vez escribir"); editor.type(file, 0, 0, "// antes\n"); }
            } else if (action < 0.78 && document) {
                steps.push("cerrar");
                editor.disk[file] = random() < 0.4 ? pick(random, TEXTS) : document.text;
                editor.close(file);
            } else if (action < 0.84) {
                steps.push("reabrir");
                editor.open(file);
            } else if (action < 0.9) {
                steps.push("ir");
                view.bridge.navigateToLocation({ startLine: 1, startColumn: 1 });
            } else if (action < 0.95 && view.includes.length > 0) {
                steps.push("abrir la inclusión");
                view.bridge.requestIncludeOpen(view.includes[0]);
            } else if (view.trail.length > 1) {
                steps.push("volver");
                view.bridge.requestTrailOpen(view.trail[0].step);
            }

            await view.settle();

            const session = view.controller.document;
            const state = view.store.getState();
            const context = `semilla ${seed}: ${steps.slice(-5).join(", ")}`;

            assert.ok(request == null || view.results.has(request) || state.bindingId !== bindingId, `Sin respuesta. ${context}`);
            if (session.document.isClosed) { continue; }

            const drawn = new DiagramService().buildFromSource(session.getSource());

            assert.equal(state.version, session.version, context);
            if (drawn.ok) { assert.deepEqual(labelsOf(state.model), labelsOf(drawn.value.diagram), context); }
            else { assert.equal(state.status, "error", context); }
        }

        view.controller.dispose();
    }
});
