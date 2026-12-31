import assert from "node:assert/strict";
import test from "node:test";

import {
    createDiagramDeclarationDraft, createDiagramDeclarationIntent, updateDiagramDeclarationDraft, validateDiagramDeclarationDraft
} from "../frontend/src/editor/DiagramDeclarationEditorModel.js";
import { findEditFocus } from "../frontend/src/editor/DiagramEditContinuity.js";
import { describeDiagramInsertion } from "../frontend/src/editor/DiagramInsertionPlacement.js";
import { addMethod, chooseMethod, describeStructureMethods, removeMethod } from "../frontend/src/editor/DiagramMethodLinksModel.js";
import {
    createDiagramNodeDeleteIntent, createDiagramNodeDeletionPreview, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { describeExecutionStep } from "../frontend/src/execution/ExecutionTraceState.js";
import { createDiagramFigureGeometry } from "../frontend/src/scene/DiagramFigureGeometry.js";
import { createDiagramLabelMeasurer } from "../frontend/src/scene/DiagramLabelMetrics.js";
import { createDiagramScene } from "../frontend/src/scene/DiagramScene.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { createDiagramPlaybackTrace } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { getDiagramEdges, getDiagramNodes } from "../src/api/shared/visualization.js";
import { isDiagramModelPacket, restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";
import { applyPlan, createServices, createSession } from "./support/DiagramHostHarness.js";
import { readDiagram } from "./support/DiagramReading.js";
import { runProgram as run } from "./support/SdkPrograms.js";
import { createMethodProgram, STRUCTURE } from "./support/MethodPrograms.js";
import { createRandom } from "./support/RandomPrograms.js";
import { planFromProjection, readProjection } from "./support/ProgramReader.js";

/** Las estructuras en el diagrama: su figura, su paso, su formulario y sus métodos. */

const MEM = "incluir \"clrs.lib.mem\"\n";
const PATH = "C:/p/main.clrs";
const PERSON = "Persona\n    edad: Entero32\n    amigo: Puntero\n";
const text = (...lines) => `${lines.join("\n")}\n`;

/** El documento como lo tiene el panel: su modelo, después de cruzar el canal, y lo que se puede enlazar. */
function open(source, { files = {}, wholeDocument = true } = {}) {
    const session = createSession(PATH, source, { wholeDocument });
    const capture = readProjection(session, createServices(files));

    assert.notEqual(capture.model, null, capture.presentation.errors[0]?.message);
    if (wholeDocument) { createVisualizationMessage("diagram", "host_to_webview", { type: "diagram-includes", documentVersion: 1, ...capture.includes }); }

    const model = restoreDiagramModel(JSON.parse(JSON.stringify(capture.presentation.model)));

    return {
        capture, model, linkable: capture.includes.linkable, nodes: getDiagramNodes(model),
        structure: name => getDiagramNodes(model).find(({ type, identity }) => type === "structure" && identity.editor.identifier === name),
        apply(intent) {
            const { intent: received } = decodeVisualizationMessage("diagram", "webview_to_host", JSON.parse(JSON.stringify(
                createVisualizationMessage("diagram", "webview_to_host", { type: "diagram-edit", requestId: "e1", expectedDocumentVersion: 1, intent }))));
            const plan = planFromProjection(capture, { expectedDocumentVersion: session.version, intent: received });

            // VS Code aplica todos los cambios sobre el texto original: no se pueden pisar.
            plan.edits.forEach(({ endOffset }, index) => assert.ok(index === 0 || endOffset < plan.edits[index - 1].startOffset));

            return applyPlan(source, plan);
        }
    };
}

const methodsOf = names => names.map(name => `${name}\n`).join("");

function create(source, values, options) {
    const draft = Object.entries({ identifier: "Nodo", fields: "clave: Entero32", ...values }).reduce((current, [name, value]) =>
        updateDiagramDeclarationDraft(current, name, value), createDiagramDeclarationDraft("structure-declaration"));

    return open(source, options).apply(createDiagramDeclarationIntent(draft));
}

function update(source, values, { name = "Persona", ...options } = {}) {
    const document = open(source, options);
    const draft = Object.entries(values).reduce((current, [field, value]) =>
        updateDiagramNodeEditorDraft(current, field, value), createDiagramNodeEditorDraft(document.structure(name)));

    return document.apply(createDiagramNodeEditIntent(draft));
}

function remove(source, name = "Persona") {
    const document = open(source);

    return document.apply(createDiagramNodeDeleteIntent(document.structure(name)));
}

// La figura ---------------------------------------------------------------------------------------

test("una estructura se dibuja donde está declarada, con sus campos y sus métodos", () => {
    const { model } = open(`${MEM}x = 1\n${PERSON}Persona.Sumar(n, A[])\n    este.edad = n\nPersona.Ver()\n    escribir este.edad\nz = 2\nVacia\n    dato: Real64\nPrincipal()\n    escribir x\n`);
    const flow = model.subgraphs.find(({ id }) => id === "top_level");
    const { type, label, sections, location, identity } = flow.nodes[2];

    assert.deepEqual(flow.nodes.map(node => node.label.split("\n")[0]), ["Inicio", "x = 1", "Persona", "z = 2", "Vacia", "Principal()", "Fin"]);
    assert.deepEqual([type, label, sections], ["structure", "Persona\nedad: Entero32\namigo: Puntero\nSumar(n, A[])\nVer()", [1, 2, 2]]);
    assert.deepEqual([location.startLine, location.endLine], [3, 5]);
    assert.deepEqual(identity.editor, { identifier: "Persona", fields: "edad: Entero32\namigo: Puntero", methods: "Persona.Sumar\nPersona.Ver\n" });
    // Sin métodos no hay un tercer compartimento.
    assert.deepEqual(flow.nodes[4].sections, [1, 1]);
    // Cada método conserva su propio diagrama, con su nombre completo.
    assert.deepEqual(model.subgraphs.map(({ title }) => title), ["Persona.Sumar", "Persona.Ver", "Principal", "Flujo global"]);
    // Una flecha une cada figura con la siguiente, y en todas se puede insertar.
    assert.deepEqual(flow.edges.map(({ identity: { insertion } }) => insertion.index), [0, 1, 2, 3, 4, 5]);
});

test("asignar con un puntero o a un campo es un proceso normal", () => {
    const nodes = getDiagramNodes(readDiagram(`${MEM}${PERSON}F(p)\n    *p = 5\n    p.edad = 10\n    p.amigo.edad = *p + 1\n    (*p).edad = 2\n    A[1].edad = 3\n    p.Ver()\n`));

    assert.deepEqual(nodes.filter(({ type }) => type === "process").map(({ label, identity }) => [label, identity.figure]), [
        ["*p = 5", "assignment"], ["p.edad = 10", "assignment"], ["p.amigo.edad = *p + 1", "assignment"],
        ["(*p).edad = 2", "assignment"], ["A[1].edad = 3", "assignment"]
    ]);
    assert.equal(nodes.find(({ label }) => label === "p.Ver()").type, "call");
});

test("la figura tiene el nombre centrado y lo demás a la izquierda, con una línea entre compartimentos", () => {
    const measure = createDiagramLabelMeasurer({
        font: { fontFamily: "monospace", fontWeight: "400", fontSize: 14, lineHeight: 20 }, measureText: value => ({ width: value.length * 8 })
    });
    const scene = createDiagramScene(readDiagram(`${MEM}${PERSON}Persona.Ver()\n    escribir 1\n`));
    const measurements = measure(scene);
    const node = scene.groups.flatMap(({ nodes }) => nodes).find(({ type }) => type === "structure");
    const box = measurements.byId[node.label.id];
    const figure = createDiagramFigureGeometry(scene, measurements).byId[node.id];

    assert.equal(node.shape, "compartments");
    assert.deepEqual(box.lines.map(({ text: line, isStart = false }) => [line, isStart]),
        [["Persona", false], ["edad: Entero32", true], ["amigo: Puntero", true], ["Ver()", true]]);
    // Cuatro líneas de 20. El compartimento del nombre, con 4 px arriba y abajo, es más bajo que los demás, con 8.
    assert.deepEqual([box.height, box.dividers], [108, [24, 80]]);
    assert.deepEqual([figure.outline, figure.width, figure.height, figure.rules], [{ kind: "rect", radius: 0 }, box.width + 16, 120, [28, 84]]);
    // Cada línea de texto queda dentro de su compartimento.
    const tops = [0, ...figure.rules, figure.height];
    const baselines = box.lines.map(({ baseline }) => baseline + figure.labelBox.y);

    assert.deepEqual(baselines.map(baseline => tops.filter(top => top < baseline).length - 1), [0, 1, 1, 2]);
});

test("la vista rechaza un modelo con compartimentos que no son los de su etiqueta", () => {
    const { capture } = open(`${MEM}${PERSON}`);
    const packet = JSON.parse(JSON.stringify(capture.presentation.model));
    const change = edit => {
        const copy = structuredClone(packet);

        edit(copy.nodes.find(({ type }) => type === "structure"), copy.nodes[0]);
        return isDiagramModelPacket(copy);
    };

    assert.equal(change(() => {}), true);
    assert.equal(change(node => { node.sections = [1, 1]; }), false);
    assert.equal(change(node => { node.sections = [3, 0]; }), false);
    assert.equal(change(node => { delete node.sections; }), false);
    assert.equal(change((_node, other) => { other.sections = [1]; }), false);
});

test("el recorrido pasa por ella como un paso más, y la traza no la menciona", () => {
    const source = `${MEM}${PERSON}x = 1\nOtra\n    dato: Entero32\nsi x > 5\n    escribir x\nTercera\n    dato: Entero32\n`;
    const { model } = open(source);
    const at = (startLine, endColumn) => ({ index: startLine, location: { startLine, startColumn: 1, endLine: startLine, endColumn } });
    const steps = [at(5, 5), at(8, 8)].map((step, index) => ({ ...step, index }));
    const { nodes } = { nodes: new Map(getDiagramNodes(model).map(node => [node.id, node])) };
    const describe = trace => createDiagramPlaybackTrace(model, trace).steps.map(step => describeExecutionStep(step, nodes.get(step.presentation.nodeId)));

    assert.deepEqual(describe({ traceId: "t", status: "correct", steps }), [
        "Iniciando el programa", "Declarando Persona", "Asignando x = 1", "Declarando Otra", "Evaluando si x > 5", "Declarando Tercera", "Finalizando el programa"
    ]);
    // Si el programa se detiene antes de llegar a una, esa no se recorre.
    assert.deepEqual(describe({ traceId: "u", status: "error", steps: steps.slice(0, 1) }), ["Iniciando el programa", "Declarando Persona", "Asignando x = 1"]);
    // Cada paso llega por sus flechas: no hay saltos.
    assert.equal(createDiagramPlaybackTrace(model, { traceId: "v", status: "correct", steps }).steps.slice(1)
        .every(({ presentation: { incomingTransition } }) => incomingTransition.kind === "model-path"), true);
});

// Crear, cambiar y eliminar -----------------------------------------------------------------------

test("una estructura nueva va detrás de las inclusiones y de las que ya están al principio", () => {
    const NODE = "Nodo\n    clave: Entero32\n";

    assert.equal(create(MEM, {}), `${MEM}\n${NODE.trimEnd()}\n`);
    assert.equal(create(`${MEM}x = 1\n`, {}), `${MEM}\n${NODE}\nx = 1\n`);
    assert.equal(create(`${MEM}// de la biblioteca\n\n// nota de x\nx = 1\n`, {}), `${MEM}\n${NODE}\n// de la biblioteca\n\n// nota de x\nx = 1\n`);
    assert.equal(create(`${MEM}${PERSON}\nx = 1\nOtra\n    a: Real64\n`, {}), `${MEM}${PERSON}\n${NODE}\nx = 1\nOtra\n    a: Real64\n`);
    // La biblioteca puede llegar de otro archivo, y entonces no hay nada antes.
    assert.equal(create("incluir \"./m.clrs\"\r\nF()\r\n\tretornar 1\r\n", { fields: "a: Real64\n\n  b : Puntero  " }, { files: { "C:/p/m.clrs": MEM } }),
        "incluir \"./m.clrs\"\r\n\r\nNodo\r\n\ta: Real64\r\n\tb : Puntero\r\n\r\nF()\r\n\tretornar 1\r\n");
});

test("al cambiarla sólo se escriben su nombre y los campos distintos, con sus comentarios", () => {
    const source = `${MEM}// una persona\nPersona // aquí\n    edad: Entero32 // en años\n    // quién\n    amigo: Puntero // otra\n    alta: Real32\n\nx = 1\n`;
    const change = values => update(source, values).split("\n").slice(1, -3).join("\n");
    const HEAD = "// una persona\nPersona // aquí\n";

    assert.equal(update(source, {}), source);
    assert.equal(update(source, { fields: "edad :Entero32\n\namigo: Puntero\nalta: Real32\n" }), source);
    assert.equal(change({ identifier: "Gente" }), "// una persona\nGente // aquí\n    edad: Entero32 // en años\n    // quién\n    amigo: Puntero // otra\n    alta: Real32");
    // Cambiar uno conserva su comentario; quitarlo, sólo el de encima.
    assert.equal(change({ fields: "edad: Entero8\namigo: Puntero\nalta: Real32" }), `${HEAD}    edad: Entero8 // en años\n    // quién\n    amigo: Puntero // otra\n    alta: Real32`);
    assert.equal(change({ fields: "edad: Entero32\nalta: Real32" }), `${HEAD}    edad: Entero32 // en años\n    // quién\n    alta: Real32`);
    assert.equal(change({ fields: "nuevo: Logico\nedad: Entero32\namigo: Puntero\notro: Real64\nalta: Real32\nfin: Caracter" }),
        `${HEAD}    nuevo: Logico\n    edad: Entero32 // en años\n    // quién\n    amigo: Puntero // otra\n    otro: Real64\n    alta: Real32\n    fin: Caracter`);
    assert.equal(change({ fields: "edad: Entero32 // nueva\namigo: Puntero\nalta: Real32" }), `${HEAD}    edad: Entero32 // nueva // en años\n    // quién\n    amigo: Puntero // otra\n    alta: Real32`);
    assert.equal(change({ fields: "solo: Real64" }), `${HEAD}    solo: Real64 // en años\n    // quién`);
});

test("un campo puede ser otra estructura, y sus métodos se enlazan igual", () => {
    const DATE = "Fecha\n    dia: Entero8\n\n";
    const source = calls => `${MEM}${DATE}${PERSON}    nacimiento: Fecha\n${calls}`;
    const asMethod = source("Fecha.Ver()\n    escribir este.dia\np = Reservar(Persona)\np.nacimiento.Ver()\n");
    const asFunction = source("Ver(fecha)\n    escribir fecha.dia\np = Reservar(Persona)\nVer(p.nacimiento)\n");

    assert.equal(create(`${MEM}${DATE}x = 1\n`, { fields: "cuando: Fecha" }), `${MEM}${DATE}Nodo\n    cuando: Fecha\n\nx = 1\n`);
    assert.equal(open(asMethod).structure("Persona").identity.editor.fields, "edad: Entero32\namigo: Puntero\nnacimiento: Fecha");
    assert.equal(update(asMethod, { fields: "edad: Entero32\nnacimiento: Fecha\nboda: Fecha" }), asMethod.replace("    amigo: Puntero\n    nacimiento: Fecha\n", "    nacimiento: Fecha\n    boda: Fecha\n"));
    assert.equal(update(asMethod, { methods: "" }, { name: "Fecha" }), asFunction);
    assert.equal(update(asFunction, { methods: "Ver\n" }, { name: "Fecha" }), asMethod);
});

test("un nombre o un campo que no vale se explica, y el archivo no cambia", () => {
    const source = `${MEM}incluir "./otro.clrs"\n${PERSON}F(x)\n    retornar x\n`;
    const options = { files: { "C:/p/otro.clrs": "Lejana()\n    retornar 1\nPunto\n    x: Real64\n" } };
    const reject = (values, message) => assert.throws(() => create(source, values, options), message);

    reject({ identifier: "Persona" }, /Ya existe una estructura llamada «Persona»/u);
    reject({ identifier: "Punto" }, /Ya existe una estructura llamada «Punto»/u);
    reject({ identifier: "F" }, /Ya existe una función llamada «F»/u);
    reject({ identifier: "Lejana" }, /Ya existe una función llamada «Lejana» en otro\.clrs/u);
    reject({ identifier: "Dos nombres" }, /«Dos nombres» no puede ser el nombre de una estructura/u);
    reject({ identifier: "mientras" }, /código CLRS inválido/u);
    reject({ fields: "clave Entero32" }, /«clave Entero32» no es un campo/u);
    reject({ fields: "a: Real64\nb: Real64\na: Entero8" }, /Hay dos campos que se llaman «a»/u);
    reject({ fields: "a: Real64 /* sin cerrar" }, /«Campos» tiene un comentario/u);
    reject({ fields: " \n " }, /./u);
    assert.throws(() => update(source, { identifier: "F" }, options), /Ya existe una función/u);
    // Un comentario en un campo sí cabe.
    assert.match(create(source, { fields: "a: Real64 // un número" }, options), /\n {4}a: Real64 \/\/ un número\n/u);
});

test("de una parte del archivo se ve, pero no se cambia", () => {
    const document = open(PERSON, { wholeDocument: false });

    assert.throws(() => document.apply(createDiagramNodeEditIntent(updateDiagramNodeEditorDraft(createDiagramNodeEditorDraft(document.structure("Persona")), "identifier", "Otra"))),
        /abre el diagrama del documento completo/u);
    assert.deepEqual(document.linkable, []);
});

test("insertar una figura junto a una estructura no la rompe", () => {
    const { model } = open(`${MEM}${PERSON}Otra\n    a: Real64\n`);
    const edges = getDiagramEdges(model);

    assert.deepEqual(edges.map(edge => describeDiagramInsertion(model, edge)), [
        "Se insertará al inicio del programa, antes de «Persona».", "Se insertará en el programa, entre «Persona» y «Otra».",
        "Se insertará al final del programa, después de «Otra»."
    ]);
});

// Enlazar métodos -----------------------------------------------------------------------------------

test("enlazar una función cambia su firma, `este` y sus llamadas; soltarla la deja como estaba", () => {
    const source = text(MEM.trimEnd(), PERSON.trimEnd(),
        "CumplirAnios(persona)", "    persona.edad = persona.edad + 1 // un año", "    retornar persona",
        "Sumar(persona, n)", "    si n > 0", "        Sumar(persona.amigo, n - 1)", "    persona.edad = persona.edad + n",
        "Principal()", "    p = Reservar(Persona)", "    v = Reservar(Persona, 3)", "    A = [p]",
        "    CumplirAnios(CumplirAnios(p))", "    Sumar(Direccion(v[1]), Sumar(A[0], 2))", "    q = Direccion(p.amigo)", "    CumplirAnios(*q)");
    const linked = text(MEM.trimEnd(), PERSON.trimEnd(),
        "Persona.CumplirAnios()", "    este.edad = este.edad + 1 // un año", "    retornar este",
        "Persona.Sumar(n)", "    si n > 0", "        este.amigo.Sumar(n - 1)", "    este.edad = este.edad + n",
        "Principal()", "    p = Reservar(Persona)", "    v = Reservar(Persona, 3)", "    A = [p]",
        "    p.CumplirAnios().CumplirAnios()", "    v[1].Sumar(A[0].Sumar(2))", "    q = Direccion(p.amigo)", "    (*q).CumplirAnios()");

    assert.equal(update(source, { methods: methodsOf(["CumplirAnios", "Sumar"]) }), linked);
    assert.equal(update(linked, { methods: "" }), source);
    // También al eliminarla, y al cambiarle el nombre sólo cambian las firmas.
    assert.equal(remove(linked), source.replace(PERSON, ""));
    assert.equal(update(linked, { identifier: "Gente" }), linked.replace("\nPersona\n", "\nGente\n").replaceAll("\nPersona.", "\nGente."));
    // Una lista sin elegir no cuenta.
    assert.equal(update(source, { methods: "\n\n" }), source);
    // Y se pueden enlazar al crearla.
    assert.equal(create(source.replace(PERSON, ""), { identifier: "Persona", fields: "edad: Entero32\namigo: Puntero", methods: "CumplirAnios\n\nSumar\n" }),
        linked.replace(PERSON, `\n${PERSON}\n`));
});

test("el parámetro que ocupa el lugar de `este` no choca con otro nombre", () => {
    const release = (structure, ...lines) => {
        const source = `${MEM}${structure}\n    edad: Entero32\n${lines.join("\n")}\n`;

        return update(source, { methods: "" }, { name: structure }).split("\n").slice(3, -1);
    };

    assert.deepEqual(release("Persona", "Persona.Ver(persona)", "    retornar este.edad + persona"), ["Ver(persona2, persona)", "    retornar persona2.edad + persona"]);
    assert.deepEqual(release("ListaEnlazada", "ListaEnlazada.Ver()", "    retornar este.edad"), ["Ver(listaEnlazada)", "    retornar listaEnlazada.edad"]);
    // `paso` es una palabra del lenguaje, y `nodo` ya es la estructura.
    assert.deepEqual(release("Paso", "Paso.Ver()", "    retornar este.edad"), ["Ver(paso2)", "    retornar paso2.edad"]);
    assert.deepEqual(release("nodo", "nodo.Ver()", "    retornar este.edad"), ["Ver(nodo2)", "    retornar nodo2.edad"]);
    // Sin usar `este` no hace falta recibir nada.
    assert.deepEqual(release("Persona", "Persona.Saludar(n)", "    escribir n", "p = Reservar(Persona)", "p.Saludar(1)"),
        ["Saludar(n)", "    escribir n", "p = Reservar(Persona)", "Saludar(1)"]);
    // Tampoco puede llamarse como otra estructura.
    assert.deepEqual(release("Persona", "Persona.Ver()", "    retornar este.edad", "persona", "    a: Real64").slice(0, 2), ["Ver(persona2)", "    retornar persona2.edad"]);
    // Un parámetro con número también es la estructura; un arreglo, no.
    assert.match(update(`${MEM}${PERSON}Ver(persona[], n)\n    retornar persona[n]\n`, { methods: "Ver\n" }), /Persona\.Ver\(persona\[\], n\)\n {4}retornar persona\[n\]\n/u);
    assert.match(update(`${MEM}${PERSON}Ver(persona2, persona)\n    retornar persona2.edad + persona\n`, { methods: "Ver\n" }), /Persona\.Ver\(persona\)\n {4}retornar este\.edad \+ persona\n/u);
});

test("al soltar varios métodos a la vez, las llamadas encadenadas y las de otras estructuras quedan bien", () => {
    const HEAD = [MEM.trimEnd(), PERSON.trimEnd(), "Otra", "    edad: Entero32"];
    const source = text(...HEAD, "Persona.Uno()", "    retornar este", "Persona.Dos(n)", "    escribir este.edad + n", "    retornar este",
        "Persona.Nada()", "    retornar 0", "Persona.Usa()", "    escribir este.amigo.Nada()", "    retornar este.Uno().Dos(1).Uno()",
        "Otra.Mira()", "    retornar este.Usa()",
        "p = Reservar(Persona)", "B = Reservar(Puntero, 2)", "p.Uno().Dos(p.Uno().Nada())", "B[0].Uno()", "Dentro(v)", "    v = [p]", "    retornar v[0].Uno()");

    assert.equal(update(source, { methods: "" }), text(...HEAD, "Uno(persona)", "    retornar persona", "Dos(persona, n)", "    escribir persona.edad + n", "    retornar persona",
        "Nada()", "    retornar 0", "Usa(persona)", "    escribir Nada()", "    retornar Uno(Dos(Uno(persona), 1))",
        // `este` es ahí de otra estructura, que no tiene ese método.
        "Otra.Mira()", "    retornar este.Usa()",
        // La que está dentro no se puede quitar: habría que ejecutar `p.Uno()`.
        "p = Reservar(Persona)", "B = Reservar(Puntero, 2)", "Dos(Uno(p), Uno(p).Nada())", "Uno(B[0])", "Dentro(v)", "    v = [p]", "    retornar v[0].Uno()"));
});

test("al eliminar una estructura se va también el espacio que la separaba, y no sus comentarios", () => {
    assert.equal(remove(`${MEM}\n// una persona\n${PERSON}\n\nx = 1\n`), `${MEM}\n// una persona\nx = 1\n`);
    assert.equal(remove(`${MEM}x = 1\n${PERSON.trimEnd()}`), `${MEM}x = 1\n`);
});

test("lo que no se puede traducir se dice antes y se queda como está", () => {
    const source = text(MEM.trimEnd(), PERSON.trimEnd(), "Otra", "    edad: Entero32", "Otra.Ver()", "    retornar 0",
        "Persona.Ver()", "    retornar este.edad", "Persona.Nada()", "    retornar 0", "Persona.Doble()", "    retornar este.Ver() * 2",
        "Crecer(persona)", "    persona.edad = 1",
        "F(v)", "    retornar v[1].Doble()",
        "p = Reservar(Persona)", "Crecer(NULO)", "Crecer(/* quién */ p)", "Crecer(p)", "x = p.Ver()", "x = Reservar(Persona).Nada()", "x = p.Nada()");
    const { linkable } = open(source);
    const lines = Object.fromEntries(linkable.map(({ name, callLines, keptLines }) => [name, [callLines, keptLines]]));
    const line = value => source.split("\n").indexOf(value) + 1;

    assert.deepEqual(lines["Persona.Ver"], [[line("    retornar este.Ver() * 2"), line("x = p.Ver()")], [line("x = p.Ver()")]]);
    assert.deepEqual(lines["Persona.Nada"], [[line("x = Reservar(Persona).Nada()"), line("x = p.Nada()")], [line("x = Reservar(Persona).Nada()")]]);
    assert.deepEqual(lines["Persona.Doble"][1], [line("    retornar v[1].Doble()")]);
    assert.deepEqual(lines.Crecer[1], [line("Crecer(NULO)"), line("Crecer(/* quién */ p)")]);

    const changed = update(source, { methods: methodsOf(["Crecer"]) }).split("\n");

    assert.deepEqual(changed.slice(-9, -1), ["    retornar v[1].Doble()", "p = Reservar(Persona)", "Crecer(NULO)", "Crecer(/* quién */ p)", "p.Crecer()",
        "x = p.Ver()", "x = Reservar(Persona).Nada()", "x = Nada()"]);
    // La de `este` es seguro de la misma estructura.
    assert.ok(changed.includes("    retornar Ver(persona) * 2"));
});

test("lo que no puede ser un método, o dejar de serlo, se explica en el formulario y lo rechaza el Host", () => {
    const source = text(MEM.trimEnd(), PERSON.trimEnd(), "Persona.Ver()", "    retornar 1", "Ver()", "    retornar 2",
        "Valor(persona)", "    retornar persona", "f = Valor", "Propio(persona)", "    este = 1", "    retornar este",
        "Cambia(persona)", "    persona = NULO", "Ajena(otra)", "    otra = NULO", "edad(persona)", "    retornar 1",
        "Lee(persona)", "    leer persona", "Otra", "    a: Real64", "Otra.Suyo()", "    retornar 1");
    const { linkable, structure } = open(source);
    const draft = createDiagramNodeEditorDraft(structure("Persona"));
    const describe = methods => describeStructureMethods({ ...draft, values: { ...draft.values, methods: methodsOf(methods) } }, "Persona", linkable);
    const problem = (methods, message) => {
        const { rows, released, isValid } = describe(methods);

        assert.equal(isValid, false);
        assert.match([...rows, ...released].find(row => row?.problem)?.problem, message);
        assert.throws(() => update(source, { methods: methodsOf(methods) }), message);
    };

    problem([], /«Persona\.Ver» no puede volver a ser una función: ya hay algo que se llama «Ver»/u);
    problem(["Persona.Ver", "Ver"], /Hay otro método que se llama «Ver»/u);
    problem(["Persona.Ver", "Valor"], /«Valor» se usa sin llamarla en la línea 11/u);
    problem(["Persona.Ver", "Propio"], /«Propio» ya usa el nombre «este» en la línea 13/u);
    problem(["Persona.Ver", "Cambia"], /«Cambia» da otro valor a «persona» en la línea 16/u);
    problem(["Persona.Ver", "Lee"], /«Lee» da otro valor a «persona» en la línea 22/u);
    problem(["Persona.Ver", "Otra.Suyo"], /«Otra\.Suyo» es un método de «Otra»/u);
    problem(["Persona.Ver", "Persona.Ver"], /«Persona\.Ver» ya está en otra lista/u);
    problem(["Persona.Ver", "edad"], /«edad» es también el nombre de un campo/u);
    problem(["Persona.Ver", "NoExiste"], /«NoExiste» ya no está en el archivo/u);
    // Con otro nombre, el parámetro se queda y sólo gana el prefijo.
    assert.equal(describe(["Persona.Ver", "Ajena"]).rows[1].signature, "Persona.Ajena(otra)");
    assert.match(update(source, { methods: methodsOf(["Persona.Ver", "Ajena"]) }), /\nPersona\.Ajena\(otra\)\n {4}otra = NULO\n/u);
});

test("el formulario empieza sin listas, y cada una ofrece lo que no está en otra", () => {
    const { linkable, structure } = open(text(MEM.trimEnd(), PERSON.trimEnd(), "Persona.Ver()", "    retornar este.edad",
        "Otra", "    a: Real64", "Otra.Suyo()", "    retornar 1", "Sumar(persona, n)", "    retornar persona.edad + n", "Saludar()", "    escribir 1",
        "Principal()", "    DENTRO()", "        retornar 1", "    p = Reservar(Persona)", "    escribir Sumar(p, 1), p.Ver()", "    Saludar()"));
    const empty = createDiagramDeclarationDraft("structure-declaration");
    const draft = createDiagramNodeEditorDraft(structure("Persona"));
    const labels = (value, structureName = "Persona") => describeStructureMethods({ ...draft, values: { ...draft.values, methods: value } }, structureName, linkable)
        .options.map(options => options.map(({ label }) => label));

    assert.deepEqual([empty.values.methods, describeStructureMethods(empty, null, linkable).names], ["", []]);
    assert.equal(validateDiagramDeclarationDraft(empty).valid, false);
    // Ni las de otra estructura, ni las de dentro de otra función, ni `Principal`.
    assert.deepEqual(labels(addMethod("")), [["Ninguno", "Ver", "Sumar", "Saludar"]]);
    assert.deepEqual(labels(addMethod(""), null), [["Ninguno", "Sumar", "Saludar"]]);

    const chosen = chooseMethod(addMethod(addMethod(draft.values.methods)), 1, "Sumar");

    assert.equal(chosen, "Persona.Ver\nSumar\n\n");
    assert.deepEqual(labels(chosen), [["Ninguno", "Ver", "Saludar"], ["Ninguno", "Sumar", "Saludar"], ["Ninguno", "Saludar"]]);
    assert.equal(removeMethod(chosen, 1), "Persona.Ver\n\n");
    assert.equal(removeMethod(addMethod(""), 0), "");

    // Cómo queda cada firma, y qué pasa con sus llamadas.
    const { rows, released } = describeStructureMethods({ ...draft, values: { ...draft.values, identifier: "Persona", methods: "Sumar\nSaludar\n\n" } }, "Persona", linkable);

    assert.deepEqual(rows.map(row => row && [row.signature, ...row.notes]), [
        ["Persona.Sumar(n)", "Cambiará 1 llamada."],
        ["Persona.Saludar()", "No recibe «persona», así que no se sabe con qué estructura se usa: habrá que cambiar a mano la llamada de la línea 20."], null
    ]);
    assert.deepEqual(released.map(({ signature, notes }) => [signature, ...notes]), [["Ver(persona)", "Cambiará 1 llamada."]]);
    // Hasta recibir las funciones del Host no se afirma nada.
    assert.equal(describeStructureMethods(draft, "Persona", null).isValid, true);
    assert.equal(createDiagramNodeDeletionPreview(structure("Persona")).impact, "structure");
});

test("tras crearla, el foco pasa a su figura", () => {
    const intent = createDiagramDeclarationIntent(updateDiagramDeclarationDraft(updateDiagramDeclarationDraft(
        createDiagramDeclarationDraft("structure-declaration"), "identifier", "Nodo"), "fields", "clave: Entero32"));
    const { model, structure } = open(open(`${MEM}${PERSON}`).apply(intent));

    assert.equal(findEditFocus(model, intent), structure("Nodo").identity.id);
});

test("un programa hace lo mismo después de enlazar sus funciones, y después de soltarlas", { timeout: 120000 }, async () => {
    const first = Number(process.env.CLRS_METHOD_SEED ?? 1);
    const counts = { linked: 0, calls: 0 };

    await Promise.all(Array.from({ length: Number(process.env.CLRS_METHOD_COUNT ?? 12) }, async (_, index) => {
        const random = createRandom(first + index);
        const { source, names } = createMethodProgram(random);
        const chosen = open(source).linkable.filter(({ name, parameters }) => names.includes(name) && parameters[0] === "cuenta" && random() < 0.7);
        const linked = update(source, { methods: methodsOf(chosen.map(({ name }) => name)) }, { name: STRUCTURE });
        const { linkable } = open(linked);
        const isWhole = [...chosen, ...linkable].every(({ keptLines }) => keptLines.length === 0);
        const released = update(linked, { methods: "" }, { name: STRUCTURE });
        const before = await run(source);

        counts.linked += chosen.length;
        counts.calls += chosen.reduce((total, { callLines }) => total + callLines.length, 0);
        assert.deepEqual(open(linked).structure(STRUCTURE).identity.editor.methods, methodsOf(chosen.map(({ name }) => `${STRUCTURE}.${name}`)));
        if (!isWhole) { return; }
        assert.deepEqual((await run(linked)).output, before.output, `semilla ${first + index}, enlazado:\n${linked}`);
        assert.deepEqual((await run(released)).output, before.output, `semilla ${first + index}, suelto:\n${released}`);
    }));
    assert.ok(counts.linked > 12 && counts.calls > 40, JSON.stringify(counts));
});
