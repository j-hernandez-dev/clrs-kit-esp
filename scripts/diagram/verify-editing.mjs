// Ensayo optativo: cada edición hecha con el ratón o el teclado en el panel
// compilado debe dejar el mismo código que calcula el servicio del anfitrión.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { DIAGRAM_STRUCTURAL_FIGURES, getDiagramEdges, getDiagramNodes, isEditableDiagramEntity } from "../../src/api/shared/visualization.js";
import { DiagramSourceEditService } from "../../src/diagram/editing/DiagramSourceEditService.js";
import { readDiagram } from "../../test/support/DiagramReading.js";
import {
    createDiagramNodeDeleteIntent, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../../frontend/src/editor/DiagramNodeEditorModel.js";
import {
    createDiagramInsertionDraft, createDiagramInsertionIntent, selectDiagramInsertionFigure, updateDiagramInsertionDraft
} from "../../frontend/src/editor/DiagramInsertionEditorModel.js";
import {
    createDiagramDeclarationDraft, createDiagramDeclarationIntent, updateDiagramDeclarationDraft
} from "../../frontend/src/editor/DiagramDeclarationEditorModel.js";
import { DIAGRAM_EXAMPLES } from "../../test/support/DiagramExamples.js";
import { applyPlan } from "../../test/support/DiagramHostHarness.js";
import { reportPanels, runPanels } from "./panel-session.mjs";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string" }, verbose: { type: "boolean" }
} });

// Con comentarios y una función dentro de otra: editar no los pierde ni la confunde.
const SOURCE = `AUX(valor)
    si valor < 0  // caso raro
        escribir valor
        retornar 0
    DOBLE(n)
        retornar n * 2
    retornar valor

/* #implementa RF-1 */
Principal()
    dato = 1  // el primero
    leer dato
    escribir dato
    si dato == 1
        escribir "uno"
    sino si dato == 2
        escribir "dos"
        dato = 3
    si dato > 5
        dato = 5
    sino
        dato = dato + 1
    mientras dato < 3
        dato = dato + 1
    para i = 0 hasta 2
        escribir i
    para j = 2 bajahasta 0 paso 1
        escribir j
    AUX(dato)
`;

// Un programa que ya usa una estructura que todavía no está escrita.
const STRUCTURES = `incluir "clrs.lib.mem"

CumplirAnios(persona)
    persona.edad = persona.edad + 1

Principal()
    p = ReservarEnCero(Persona)
    CumplirAnios(p)
    Liberar(p)
`;

const build = source => readDiagram(source);
const model = build(SOURCE);
const nodes = getDiagramNodes(model).filter(isEditableDiagramEntity);
const edges = getDiagramEdges(model).filter(isEditableDiagramEntity);
const service = new DiagramSourceEditService();

function expected(source, intent) {
    if (intent === null) { return source; }
    return applyPlan(source, service.plan({
        sourceCode: source, documentVersion: 1, expectedDocumentVersion: 1, wholeDocument: true,
        sourceOrigin: { startLine: 1, startColumn: 1 }, intent
    }));
}

function node(figure, matches = () => true) {
    const found = nodes.find(item => item.identity.figure === figure && matches(item));
    assert.ok(found, "Falta la figura " + figure);
    return found;
}

function edge(matches, scope = edges) {
    const found = scope.find(item => matches(item.identity.insertion, item));
    assert.ok(found, "Falta la conexión");
    return found;
}

const fill = (draft, update, values = {}) => Object.entries(values).reduce((current, [name, value]) => update(current, name, value), draft);
// Con el teclado se comprueba también dónde queda el foco al terminar.
const updating = (name, target, values, via) => ({
    name: "editar " + name, target: target.identity.id, values, action: "Aceptar", via, focus: target.identity.id,
    intent: createDiagramNodeEditIntent(fill(createDiagramNodeEditorDraft(target), updateDiagramNodeEditorDraft, values))
});
const removing = (name, target, via) => ({
    name: "eliminar " + name, target: target.identity.id, action: "Eliminar", via, focus: target.identity.id,
    intent: createDiagramNodeDeleteIntent(target)
});
function inserting(name, target, figure, values = DIAGRAM_EXAMPLES[figure], { via, source } = {}) {
    const draft = selectDiagramInsertionFigure(createDiagramInsertionDraft(target), figure);
    return {
        name: "insertar " + name, target: target.identity.id, values, action: "Insertar", via, source,
        figure: draft.choices.find(choice => choice.figure === figure).label,
        focus: `node:${target.identity.insertion.containerId}/statement:${target.identity.insertion.index}`,
        intent: createDiagramInsertionIntent(fill(draft, updateDiagramInsertionDraft, values))
    };
}

const main = insertion => insertion.scopeId === "function_Principal";
const middle = edge(insertion => main(insertion) && insertion.branch === "body" && insertion.index === 1);
const empty = build("");
const write = node("write", item => item.label === "Salida dato");
const conditional = node("if", item => item.label === "dato == 1");
const cases = [
    updating("retorno", node("return", item => item.label.includes("valor")), { expression: "valor * 2" }),
    updating("retorno final vacío", node("return", item => item.label.includes("valor")), { expression: "" }),
    updating("proceso", node("assignment"), { target: "total", expression: "[1, 2]" }),
    updating("entrada", node("read"), { variables: "dato, otro" }),
    updating("salida con texto literal", write, { expressions: '"A & B <img src=x>", dato' }),
    updating("decisión", conditional, { condition: "dato == 1 y VERDAD" }),
    updating("sino si", node("if", item => item.label.includes("== 2")), { condition: "dato == 7" }),
    updating("mientras", node("while"), { condition: "dato < 30" }),
    updating("para", node("for-to"), { finalValue: "20", step: "2" }),
    updating("para sin paso", node("for-downto"), { step: "" }),
    updating("llamada", node("function-call"), { arguments: "dato + 1" }),
    updating("declaración", node("function-declaration"), { identifier: "AUXILIAR", parameters: "valor, limite" }),
    updating("proceso con teclado", node("assignment"), { expression: "9" }, "teclado"),
    updating("sin cambios", node("read"), {}),
    updating("Fin de función como retorno", node("return", item => item.synthetic), { expression: "0" }),
    removing("retorno temprano", node("return", item => item.label.includes("0"))),
    removing("proceso", node("assignment")),
    removing("entrada con teclado", node("read"), "teclado"),
    removing("rama sino si", node("if", item => item.label.includes("== 2"))),
    removing("condicional completo", conditional),
    removing("última sentencia de sino", node("assignment", item => item.identity.containerId.endsWith("/else"))),
    removing("ciclo mientras", node("while")),
    removing("ciclo para", node("for-downto")),
    removing("llamada", node("function-call")),
    removing("función", node("function-declaration")),
    ...[["proceso", "assignment"], ["entrada", "read"], ["salida", "write"], ["decisión", "if"], ["mientras", "while"],
        ["para", "for-to"], ["para descendente", "for-downto"], ["llamada", "function-call"]].map(([name, figure]) => inserting(name, middle, figure)),
    inserting("retorno en función", edge(insertion => insertion.scopeId === "function_AUX"), "return", { expression: "0" }),
    inserting("salida con teclado", middle, "write", { expressions: '"tecla"' }, { via: "teclado" }),
    inserting("en rama Sí", edge(insertion => main(insertion) && insertion.branch === "then"), "write", { expressions: '"sí"' }),
    inserting("en el No ausente", edge(insertion => main(insertion) && insertion.branch === "else" && insertion.index === 0), "write", { expressions: '"no"' }),
    inserting("dentro de un ciclo", edge((insertion, item) => item.identity.relation === "loop-entry"), "assignment", { target: "k", expression: "0" }),
    inserting("en la vuelta de un ciclo", edge((insertion, item) => item.identity.relation === "loop-back"), "write", { expressions: "dato" }),
    inserting("al salir de un ciclo", edge((insertion, item) => item.identity.relation === "loop-exit"), "write", { expressions: "dato" }),
    inserting("en documento vacío", edge(() => true, getDiagramEdges(empty)), "assignment", { target: "x", expression: "1" }, { source: "" }),
    {
        name: "crear función", create: true, values: { identifier: "Doble", parameters: "n" }, action: "Crear subproceso",
        intent: createDiagramDeclarationIntent(fill(createDiagramDeclarationDraft(), updateDiagramDeclarationDraft, { identifier: "Doble", parameters: "n" }))
    },
    updating("la función interior", node("return", item => item.label === "Retornar n * 2"), { expression: "n * 3" }),
    { ...updating("con Intro en un campo alto", write, { expressions: '"intro"' }), submitWith: "Enter" },
    { ...updating("con un texto pegado en varias líneas", write, { expressions: "dato, 2" }), values: { expressions: "dato,\n    2" } },
    { ...updating("con un resultado inválido", write, { expressions: "dato +" }), intent: null, error: /se esperaba una expresión/u },
    { ...updating("con un rechazo y el teclado", write, { expressions: "dato +" }, "teclado"), intent: null, error: /./u },
    { ...updating("con un rechazo del segundo campo", node("assignment"), { expression: "1 /*" }), submitWith: "Enter", intent: null, error: /comentario/u },
    { ...updating("sobre una revisión anterior", node("read"), { variables: "otro" }), intent: null, stale: true, error: /./u }
].filter(item => !values.only || item.name.includes(values.only));

async function open(panel, { target, create, button = create ? '[aria-label="Crear un subproceso o función"]' : null, via }) {
    const { driver, state, until } = panel;
    const id = JSON.stringify(target);
    if (button) {
        await driver.click(await state(`panel.center(${JSON.stringify(button)})`));
    } else if (via === "teclado") {
        await state(`panel.entity(${id}).focus()`);
        await driver.press("Enter");
    } else {
        const point = await until(() => state(`panel.point(${id})`), `Ningún punto responde por ${target}.`);
        await driver.click(point);
    }
    const dialog = await until(() => state("panel.dialog()"), `No se abrió el formulario de ${target ?? "función"}.`);
    if (target) { assert.deepEqual(await state("panel.selected()"), [target]); }
    return dialog;
}

async function submit(panel, { figure, values: fields = {}, action, via, submitWith, stale, intent }) {
    const { driver, state, until, session } = panel;
    if (figure) {
        await driver.click(await state(`panel.middle([...panel.form.querySelectorAll("[role=option]")]
            .find(item => item.querySelector("small").textContent.trim() === ${JSON.stringify(figure)}))`));
    }
    for (const [name, value] of Object.entries(fields)) {
        await until(() => state(`panel.edit(${JSON.stringify(name)})`), "Falta el campo " + name);
        if (value === "") { await driver.press("Delete"); }
        else { await driver.insertText(value); }
    }
    if (stale) { await panel.write(session.getSource() + "\n", { announce: false }); }
    if (submitWith) { await driver.press(submitWith); return intent; }
    async function activate(text) {
        const button = `panel.button(${JSON.stringify(text)})`;
        await until(() => state(`${button}?.disabled === false`), "No está disponible " + text);
        if (via === "teclado") {
            // Eliminar está antes del primer campo, que recibe el foco al abrir.
            const back = text === "Eliminar" ? 8 : 0;
            for (let i = 0; i < 20 && await state("panel.focused()") !== text; i++) { await driver.press("Tab", back); }
            assert.equal(await state("panel.focused()"), text, "El teclado no alcanza " + text);
            await driver.press("Enter");
        } else {
            // El formulario puede crecer al elegir una figura: esperar a que
            // siga en el mismo sitio dos fotogramas después.
            await driver.click(await until(() => state(`(async () => {
                const before = panel.middle(${button});
                for (let i = 0; i < 2; i++) { await new Promise(resolve => frames[0].requestAnimationFrame(resolve)); }
                const after = panel.middle(${button});
                return before.join() === after.join() && after;
            })()`), "El formulario no deja de moverse."));
        }
    }
    await activate(action);
    if (action === "Eliminar") { await activate("Eliminar definitivamente"); }
    return intent;
}

// Las comprobaciones se reparten entre dos navegadores. Con más, Edge
// compite consigo mismo y sus órdenes agotan el plazo.
const SHARDS = 2;

async function exercise(panel, shard) {
    const mine = (item, i) => i % SHARDS === shard;
    const { state, until, session, intents, driver } = panel;
    const results = new Map();
    const problems = [];
    async function attempt(name, action) {
        try { results.set(name, await action()); }
        catch (error) {
            problems.push(`${name}: ${error.message}`);
            // Un fallo no debe arrastrar a los casos siguientes.
            await driver.press("Escape");
            await driver.press("Escape");
            await panel.write(SOURCE).catch(() => {});
        }
    }
    // Cada figura y flecha editable abre su propio formulario con sus datos.
    const order = await state("panel.identities()");
    if (shard === 0) { await attempt("figuras y flechas alcanzables con el tabulador", async () => [...order].sort()); }
    if (shard === 0) {
        // Los ámbitos se recorren en el orden del código.
        await attempt("orden de los ámbitos", async () => {
            const scopeOf = new Map([...nodes, ...edges].map(({ identity }) =>
                [identity.id, identity.insertion?.scopeId ?? identity.id.match(/^node:([^/]+)/u)[1]]));
            const seen = order.filter(Boolean).map(id => scopeOf.get(id)).filter((scope, i, all) => scope !== all[i - 1]);
            assert.deepEqual(seen, ["function_AUX", "function_DOBLE", "function_Principal", "top_level"]);
        });
    }
    for (const entity of values.only ? [] : [...nodes, ...edges].filter(mine)) {
        const { id } = entity.identity;
        await attempt("abrir " + id, async () => {
            const dialog = await open(panel, { target: id });
            await driver.press("Escape");
            await until(async () => await state("panel.dialog()") === null, "Escape no cerró el formulario.");
            assert.deepEqual(await state("panel.selected()"), []);
            assert.equal(await state("panel.focused()"), id, "El foco vuelve a la figura al cancelar.");
            return dialog;
        });
    }

    for (const item of cases.filter(mine)) {
        await attempt(item.name, async () => {
            const source = item.source ?? SOURCE;
            if (session.getSource() !== source || item.source !== undefined) { await panel.write(source); }
            const dialog = await open(panel, item);
            const requests = intents.length;
            await submit(panel, item);
            const unchanged = item.intent === null && !item.error;
            if (item.error) {
                const { error } = await until(async () => { const open = await state("panel.dialog()"); return open?.error && open; }, "No se informó el rechazo.");
                assert.match(error, item.error);
                assert.equal(session.getSource(), item.stale ? source + "\n" : source, "Un rechazo no debe escribir.");
                // El foco vuelve al campo que se escribía: se corrige, o se cierra con Escape, sin tocar el ratón.
                assert.equal(await state("panel.focused()"), Object.keys(item.values).at(-1), "El foco tras el rechazo.");
                await driver.press("Escape");
                await until(async () => await state("panel.dialog()") === null, "Escape no cerró el formulario.");
                assert.equal(await state("panel.focused()"), item.target, "El foco vuelve a la figura.");
                if (item.stale) { await panel.write(SOURCE); }
                return { dialog, error };
            }
            await until(async () => await state("panel.dialog()") === null, async () =>
                "El formulario sigue abierto: " + JSON.stringify(await state("panel.dialog()")));
            assert.equal(intents.length - requests, unchanged ? 0 : 1, "Solicitudes enviadas");
            const text = session.getSource();
            assert.equal(text, expected(source, item.intent));
            if (!unchanged) {
                await panel.updated();
                if (item.via === "teclado") {
                    await until(async () => await state("panel.focused()") === item.focus, async () =>
                        `El foco quedó en ${await state("panel.focused()")} y no en ${item.focus}.`);
                }
                // Deshacer devuelve el texto y el mismo diagrama.
                const before = (item.source === undefined ? model : empty);
                await panel.write(source);
                assert.deepEqual(new Set((await state("panel.identities()")).filter(Boolean)),
                    new Set([...getDiagramNodes(before), ...getDiagramEdges(before)].filter(isEditableDiagramEntity).map(entity => entity.identity.id)));
            }
            return { dialog, intent: intents.at(-1) ?? null, text };
        });
    }

    // Una identidad es una posición: al cambiar el código con el formulario
    // abierto debe seguir a su figura con lo escrito, o cerrarse.
    const first = "    dato = 1  // el primero\n";
    const read = node("read").identity.id;
    for (const { name, target, field, change, follows, identity } of values.only ? [] : [
        { name: "una línea anterior desplaza la figura", target: read, field: "variables", follows: true,
            change: SOURCE.replace(first, "    nueva = 0\n" + first), identity: "node:function_Principal/body/statement:2" },
        { name: "una función anterior desplaza la flecha", target: middle.identity.id, field: "target", follows: true,
            change: "Otra(n)\n    escribir n\n    escribir n\n\n" + SOURCE },
        { name: "un cambio ajeno conserva lo escrito", target: read, field: "variables", follows: true, change: SOURCE + "\n", identity: read },
        { name: "la figura elegida cambia en el código", target: read, field: "variables", follows: false,
            change: SOURCE.replace("    leer dato\n", "    leer otro\n") },
        { name: "la figura elegida desaparece", target: read, field: "variables", follows: false, change: SOURCE.replace("    leer dato\n", "") }
    ].filter(mine)) {
        await attempt(name, async () => {
            await panel.write(SOURCE);
            const before = await open(panel, { target });
            assert.ok(await state(`panel.edit(${JSON.stringify(field)})`));
            await driver.insertText("escrito");
            await panel.write(change);
            const after = await until(async () => {
                const dialog = await state("panel.dialog()");
                return Boolean(dialog) === follows && { dialog };
            }, follows ? "El formulario se cerró." : "El formulario quedó sobre otra figura.");
            if (follows) {
                assert.deepEqual(after.dialog, { ...before, fields: { ...before.fields, [field]: "escrito" } });
                const [selected] = await state("panel.selected()");
                if (identity) { assert.equal(selected, identity); }
                await driver.press("Escape");
            }
            assert.equal(session.getSource(), change);
            return after;
        });
    }

    if (shard === 1 && (!values.only || "avisos al salir del campo".includes(values.only))) { await attempt("avisos al salir del campo", async () => {
        await panel.write(SOURCE);
        await open(panel, { target: middle.identity.id });
        const choose = async figure => driver.click(await state(`panel.middle([...panel.form.querySelectorAll("[role=option]")]
            .find(item => item.querySelector("small").textContent.trim() === ${JSON.stringify(figure)}))`));
        const notices = () => state(`panel.texts(".diagram-node-editor-field-error, .diagram-call-hint-warning")`);
        const field = () => state("frames[0].document.activeElement.name ?? null");
        const expect = async (expected, message) => {
            await state("panel.settle()");
            assert.deepEqual(await notices(), expected, message);
        };

        await choose("Llamada");
        await until(async () => await field() === "identifier", "El primer campo no recibe el foco.");
        assert.deepEqual((await state("panel.dialog()")).fields, { identifier: "", arguments: "" });
        await expect([], "Al abrir no se avisa.");
        await driver.insertText("Nad");
        await expect([], "Mientras se escribe no se avisa.");
        await driver.press("Tab");
        await expect(["No hay una función «Nad» en este documento ni en lo que incluye."], "Al salir del campo sí.");
        await driver.press("Tab", 8);
        await driver.insertText("x");
        await expect([], "Al volver a escribir el aviso se retira.");
        // Elegir otra figura empieza de nuevo, sin avisos de la anterior.
        await choose("Asignación");
        await until(async () => await field() === "target", "El primer campo no recibe el foco.");
        await expect([], "Otra figura no hereda avisos.");
        await driver.press("Tab");
        await expect(["Completa este campo."], "Falta el primero.");
        // El aviso no mueve el botón que se está pulsando.
        await driver.click(await state(`panel.middle(panel.button("Cancelar"))`));
        await until(async () => await state("panel.dialog()") === null, "Cancelar no respondió a la primera pulsación.");
        return "correcto";
    }); }

    if (shard === 0 && (!values.only || "estructuras y sus métodos".includes(values.only))) { await attempt("estructuras y sus métodos", async () => {
        const button = '[aria-label="Crear un tipo de dato / estructura"]';
        const { STRUCTURE_DECLARATION } = DIAGRAM_STRUCTURAL_FIGURES;
        // Hace lo mismo en el panel y en el servicio, y devuelve cómo queda el código.
        async function change(source, item, method = null) {
            await open(panel, item);
            if (method !== null) {
                await driver.click(await state(`panel.center('[aria-label="Agregar método"]')`));
                await until(() => state(`Boolean(panel.document.querySelector('[aria-label="Método 1"]'))`), "No se agregó la lista.");
                await state(`panel.choose("Método 1", ${JSON.stringify(method)})`);
            }
            await submit(panel, item);
            await until(async () => await state("panel.dialog()") === null, async () => JSON.stringify(await state("panel.dialog()")));
            assert.equal(session.getSource(), expected(source, item.intent));
            await panel.updated();
            return session.getSource();
        }
        const figure = source => getDiagramNodes(build(source)).find(item => item.identity.figure === STRUCTURE_DECLARATION);
        const drawn = async () => await state(`panel.texts(".node-structure text")`);

        await panel.write(SOURCE);
        assert.equal(await state(`panel.document.querySelector('${button}').disabled`), true, "Sin la biblioteca no se puede crear.");
        await panel.write(STRUCTURES);

        const fields = { identifier: "Persona", fields: "edad: Entero32" };
        let source = await change(STRUCTURES, {
            button, values: fields, action: "Crear tipo de dato",
            intent: createDiagramDeclarationIntent(fill(createDiagramDeclarationDraft(STRUCTURE_DECLARATION), updateDiagramDeclarationDraft, fields))
        });

        assert.deepEqual(await drawn(), ["Personaedad: Entero32"]);

        source = await change(source, updating("la estructura", figure(source), { fields: "edad: Entero32\nmadre: Puntero" }));
        const linked = updating("los métodos", figure(source), { methods: "CumplirAnios" });
        source = await change(source, { ...linked, values: {} }, "CumplirAnios");
        assert.match(source, /Persona\.CumplirAnios\(\)\n {4}este\.edad = este\.edad \+ 1[^]*\n {4}p\.CumplirAnios\(\)/u);
        assert.deepEqual(await drawn(), ["Personaedad: Entero32madre: PunteroCumplirAnios()"]);

        // Al eliminarla, su método vuelve a ser una función.
        return change(source, removing("la estructura", figure(source)));
    }); }

    if (shard === 0 && !values.only) { await attempt("una edición dibuja una sola vez", async () => {
        await panel.write(SOURCE);
        await state("panel.countDrawings()");
        // Más que un dibujo completo: ninguno queda cancelado sin contarse.
        panel.latencyMs = 900;
        const item = cases.find(({ name }) => name === "editar entrada");
        await open(panel, item);
        await submit(panel, item);
        await until(() => session.getSource() !== SOURCE, "No se aplicó la edición.");
        await panel.rendered();
        panel.latencyMs = 0;
        const end = Date.now() + 900;
        await until(() => Date.now() > end, "");
        assert.equal(await state("panel.drawings"), 1, "Dibujos por edición");
    }); }
    return { results, problems };
}

const outcome = await runPanels({ browser, shards: SHARDS, source: SOURCE, exercise });
process.exitCode = reportPanels(outcome) ? 1 : 0;
