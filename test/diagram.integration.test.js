import test from "node:test";
import assert from "node:assert/strict";

import { build } from "../src/diagram/model/DiagramVisitor.js";
import { findDiagramNodeAtLocation, getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { getDiagramEdges } from "../src/diagram/model/DiagramEditableIdentity.js";
import { DiagramDocumentProjection } from "../src/diagram/document/DiagramDocumentProjection.js";
import { describeRevisionDrift, locateInDrawnRevision } from "../src/diagram/model/DiagramRevisionDrift.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";
import { createVisualizationMessage } from "../src/api/shared/webview.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { TestCoverageStore } from "../extension/testing/TestCoverageStore.js";
import { createTestCoverage } from "../src/testing/index.js";
import { createDiagramCoverageState, getCoveragePercentage } from "../frontend/src/coverage/DiagramCoverageState.js";
import { bindDiagramInteractions, highlightDiagramCoverage } from "../frontend/src/interaction/DiagramDomInteraction.js";
import { createDiagramRenderSession } from "../frontend/src/renderer/DiagramRenderJob.js";
import { createDiagramNodeEditIntent, createDiagramNodeEditorDraft } from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { createDiagramScene, describeDiagramDrawing } from "../frontend/src/scene/DiagramScene.js";
import { DiagramModelStore } from "../frontend/src/state/DiagramModelStore.js";
import { createController, createServices, createSession } from "./support/DiagramHostHarness.js";
import { createDiagramView } from "./support/DiagramViewDouble.js";
import { readProjection, readTree } from "./support/ProgramReader.js";

const modelOf = source => build(parseSource(source).ast);

// Ubicaciones ------------------------------------------------------------------------------

const BLOCKS = [
    "total = 0", //                1
    "para i = 1 hasta 2", //       2
    "    total = total + i", //    3
    "mientras total > 1", //       4
    "    total = total - 1", //    5
    "si total > 5", //             6
    "    escribir \"a\"", //       7
    "sino", //                     8
    "    escribir \"b\"", //       9
    "si total > 7", //            10
    "    escribir \"c\"", //      11
    "escribir total" //           12
].join("\n");

test("una instrucción que sigue a un bloque no se confunde con ese bloque", () => {
    const model = modelOf(BLOCKS);
    const at = (line, column = 1) => findDiagramNodeAtLocation(model, { startLine: line, startColumn: column })?.label;
    for (const [line, label] of [[1, "total = 0"], [3, "total = total + i"], [4, "total > 1"], [5, "total = total - 1"],
        [6, "total > 5"], [7, "Salida \"a\""], [9, "Salida \"b\""], [10, "total > 7"], [11, "Salida \"c\""], [12, "Salida total"]]) {
        for (const column of [1, 6, 14]) { assert.equal(at(line, column), label, `Línea ${line}, columna ${column}`); }
    }
    // Una línea sin instrucción propia sigue perteneciendo a su bloque.
    assert.equal(at(8), "total > 5");
});

test("al reproducir, la condición de un si posterior a un ciclo es su propio paso", () => {
    const model = modelOf(BLOCKS);
    const at = (startLine, startColumn = 1) => ({ startLine, startColumn });
    // El orden real de los eventos de ese programa, con un ciclo que termina.
    const locations = [at(1), at(2, 10), at(2, 18), at(3, 5), at(2, 18), at(2, 18), at(3, 5), at(2, 18), at(2, 18),
        at(4, 10), at(5, 5), at(4, 10), at(6, 4), at(9, 5), at(10, 4), at(12)];
    const { steps } = createDiagramPlaybackTrace(model, {
        traceId: "t", status: "correct", steps: locations.map((location, index) => ({ index, location }))
    });
    const labels = steps.map(step => findDiagramExecutionNode(model, step).label);
    assert.deepEqual(labels.slice(labels.indexOf("total > 1")), ["total > 1", "total = total - 1", "total > 1", "total > 5",
        "Salida \"b\"", "total > 7", "Salida total", "Fin"]);
    // Cada paso llega por conexiones del modelo, sin saltos.
    assert.ok(steps.slice(1).every(step => step.presentation.incomingTransition.kind === "model-path"));
});

test("dos funciones con el mismo nombre se dibujan, y se edita la elegida", async () => {
    const source = "F(a)\n    escribir a\n\nF(b)\n    escribir b\n\nPrincipal()\n    F(1)\n";
    const session = createSession("C:/p/main.clrs", source);
    const host = createController(session, createServices({}));
    await host.send({ type: "webview-ready" });
    const { projection } = host.last("diagram-model");
    assert.match(projection.semanticDiagnostics[0].message, /«F» ya fue declarada/u);
    const model = restoreDiagramModel(projection.model);
    assert.deepEqual(createDiagramScene(model).groups.map(group => group.title?.text), ["F", "F", "Principal", "Flujo global"]);
    const identities = getDiagramNodes(model).map(node => node.identity.id);
    assert.equal(new Set(identities).size, identities.length);
    // Una llamada lleva a la primera, que es la que vale.
    const [first, second] = model.subgraphs;
    assert.equal(getDiagramNodes(model).find(node => node.type === "call" && node.label === "F(1)").reference.subgraphId, first.id);

    const edit = async (node, values) => {
        const draft = createDiagramNodeEditorDraft(node);
        const intent = createDiagramNodeEditIntent({ ...draft, values: { ...draft.values, ...values } });
        await host.send({ type: "diagram-edit", requestId: "r" + session.version, expectedDocumentVersion: session.version, intent });
        assert.deepEqual(host.failures, []);
        return session.getSource();
    };
    // Cambiar el nombre de la segunda es justo la forma de corregirlo.
    assert.equal(await edit(second.nodes[0], { identifier: "G" }), source.replace("F(b)", "G(b)"));
    const fixed = restoreDiagramModel(host.last("diagram-model").projection.model);
    assert.deepEqual(fixed.subgraphs.map(({ id }) => id), ["function_F", "function_G", "function_Principal", "top_level"]);
});

// Cobertura --------------------------------------------------------------------------------

const point = (line, hitCount) => ({
    pointId: `statement:${line}:1:${line}:9`, kind: "statement", name: null, hitCount, outcomeCounts: null,
    location: { startLine: line, startColumn: 1, endLine: line, endColumn: 9 }
});
const coverageOf = points => createTestCoverage({ points });

test("la cobertura que publica una prueba llega a la vista, sin la ruta del archivo", async () => {
    const store = new TestCoverageStore();
    const session = createSession("C:/p/main.clrs", "a = 1\nb = 2\n");
    session.matchesTestCoverage = ({ documentVersion }) => documentVersion === session.version;
    const context = createController(session, createServices({}), { controller: { testCoverageStore: store } });
    await context.send({ type: "webview-ready" });
    store.publish({ sourcePath: "C:/p/main.clrs", documentVersion: session.version, coverage: coverageOf([point(1, 2), point(2, 0)]) });
    // El panel simulado aplica el mismo contrato que el real: un mensaje inválido no se registra.
    const { coverage } = context.last("test-coverage");
    assert.deepEqual(coverage.points.map(({ location, hitCount }) => [location, hitCount]), [
        [{ startLine: 1, startColumn: 1, endLine: 1, endColumn: 9 }, 2], [{ startLine: 2, startColumn: 1, endLine: 2, endColumn: 9 }, 0]
    ]);
    assert.doesNotMatch(JSON.stringify(coverage), /main\.clrs/u);
});

test("el porcentaje es el de VS Code: también cuentan los dos resultados de cada condición", () => {
    const percentageOf = summary => getCoveragePercentage(createDiagramCoverageState({ points: [], summary }));

    // Un ciclo y una decisión de cinco puntos, con uno de sus cuatro resultados sin probar.
    assert.equal(percentageOf({
        totalPoints: 5, coveredPoints: 4, totalBranchOutcomes: 2, coveredBranchOutcomes: 1, totalLoopOutcomes: 2, coveredLoopOutcomes: 2
    }), 78);
    assert.equal(percentageOf({ totalPoints: 3, coveredPoints: 3 }), 100);
    assert.equal(percentageOf(null), 0);
});

/** Vista mínima: un elemento por figura. */
function fakeView(model) {
    const element = () => {
        const attributes = new Map(), listeners = new Map(), classes = new Set();
        return {
            attributes, listeners, classList: { add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)) },
            setAttribute: (name, value) => attributes.set(name, String(value)), removeAttribute: name => attributes.delete(name), getAttribute: name => attributes.get(name) ?? null,
            addEventListener: (type, listener) => listeners.set(type, listener), removeEventListener: type => listeners.delete(type),
            ownerDocument: { createElementNS: () => ({ setAttribute() {}, remove() {}, textContent: "" }) }, title: null, prepend(title) { this.title = title; }
        };
    };
    const nodes = new Map(getDiagramNodes(model).map(node => [node.id, element()]));
    const svgElement = element();
    return createDiagramView({
        svgElement, nodes, createElement: element,
        /** Un solo manejador en el SVG atiende a todas las figuras. */
        press(target) { svgElement.listeners.get("click")({ target, preventDefault() {}, stopPropagation() {} }); }
    });
}

test("en un fragmento la cobertura se busca con las líneas del archivo", () => {
    const session = createSession("C:/p/main.clrs", "c = 3\nd = 4\n", { wholeDocument: false });
    session.getSourceOrigin = () => ({ startLine: 3, startColumn: 1 });
    const { model } = readProjection(session, createServices({}));
    const coverage = createDiagramCoverageState(coverageOf([point(1, 1), point(2, 1), point(3, 1), point(4, 0)]));
    const seen = highlightDiagramCoverage({ view: fakeView(model), diagram: model, coverage });
    const labels = new Map(getDiagramNodes(model).map(node => [node.id, node.label]));
    assert.deepEqual(seen.map(({ nodeId, status }) => [labels.get(nodeId), status]), [["c = 3", "covered"], ["d = 4", "uncovered"]]);
});

// Revisiones inválidas ---------------------------------------------------------------------

test("una ubicación del texto actual se traduce a la revisión dibujada", () => {
    const drawn = ["a", "b", "c", "d"];
    const locate = (current, line, origin) => {
        const drift = describeRevisionDrift(
            { sourceCode: drawn.join("\n"), sourceOrigin: { startLine: 1, startColumn: 1 } },
            { sourceCode: current.join("\r\n"), sourceOrigin: { startLine: origin ?? 1, startColumn: 1 } });
        return locateInDrawnRevision({ startLine: line, startColumn: 3, endLine: line, endColumn: 5 }, drift)?.startLine ?? null;
    };
    const lines = current => current.map((line, i) => locate(current, i + 1));
    assert.deepEqual(lines(drawn), [1, 2, 3, 4]);
    assert.deepEqual(lines(["a", "b", "B", "c", "d"]), [1, 2, null, 3, 4], "Una línea nueva no tiene figura");
    assert.deepEqual(lines(["a", "b!", "c", "d"]), [1, 2, 3, 4], "La línea que se escribe sigue siendo la suya");
    assert.deepEqual(lines(["a", "d"]), [1, 4], "Tras borrar");
    assert.deepEqual(lines(["a", "x", "y", "z", "c", "d"]), [1, 2, null, null, 3, 4]);
    assert.deepEqual(lines([...drawn, "e"]), [1, 2, 3, 4, null]);
    assert.equal(locate(drawn, 7, 5), null, "Un fragmento que se movió no se compara");
    assert.equal(locateInDrawnRevision(null, null), null);
    assert.deepEqual(locateInDrawnRevision({ line: 1 }, null), null);
    // Un rango que empieza antes del cambio y termina después.
    assert.deepEqual(locateInDrawnRevision({ startLine: 3, endLine: 6 }, { startLine: 2, removedLines: 0, addedLines: 1 }), { startLine: 2, endLine: 5 });
});

test("el Host informa del cambio sólo mientras el código no se puede dibujar", () => {
    const session = createSession("C:/p/main.clrs", "a = 1\nb = 2\n");
    const projection = new DiagramDocumentProjection({ ...createServices({}), readTree });
    const read = text => { session.edit(text); return readProjection(session, projection).presentation; };
    assert.equal("drift" in readProjection(session, projection).presentation, false);
    const broken = read("a = 1\nsi (\nb = 2\n");
    assert.equal(broken.status, "error");
    assert.deepEqual(broken.drift, { startLine: 2, removedLines: 0, addedLines: 1 });
    // Siempre respecto al último dibujo, no a la revisión anterior.
    assert.deepEqual(read("a = 1\nsi (\nsi (\nb = 2\n").drift, { startLine: 2, removedLines: 0, addedLines: 2 });
    assert.equal("drift" in read("a = 1\nc = 3\nb = 2\n"), false);
    const message = projection => ({ type: "diagram-model", projection, sourceOrigin: null, documentVersion: 1, wholeDocument: true, selection: null });
    const create = value => createVisualizationMessage("diagram", "host_to_webview", message(value));
    assert.ok(create(broken));
    assert.throws(() => create({ ...broken, drift: { startLine: 0, removedLines: 0, addedLines: 1 } }));
    assert.throws(() => create({ ...read("a = 1\n"), drift: broken.drift }));
});

// Actualizar sin reconstruir ---------------------------------------------------------------

test("dos revisiones que se ven igual comparten dibujo aunque cambien de línea", () => {
    const source = "Doble(x)\n    retornar x * 2\nPrincipal()\n    a = Doble(1)\n    escribir a\n";
    const drawing = text => describeDiagramDrawing(modelOf(text));
    assert.equal(drawing(source), drawing(source.replace("Principal()", "// Nota\n\nPrincipal()")));
    assert.equal(drawing(source), drawing(source.replace("a = Doble(1)", "a   =   Doble( 1 )")));
    for (const [from, to] of [["a = Doble(1)", "a = Doble(2)"], ["    escribir a\n", ""], ["    escribir a\n", "    escribir a\n    escribir a\n"], ["Doble(x)\n    retornar x", "Doble(z)\n    retornar z"]]) {
        assert.notEqual(drawing(source), drawing(source.replace(from, to)), to);
    }
    assert.equal(describeDiagramDrawing(null), "");
});

test("una figura abre su línea vigente después de un cambio que no se dibuja", () => {
    const before = modelOf("a = 1\nb = 2\n"), after = modelOf("a = 1\n\n// Nota\nb = 2\n");
    const view = fakeView(before), opened = [];
    const binding = bindDiagramInteractions({ view, diagram: before, onEntitySelect: entity => opened.push(entity?.location.startLine) });
    const { id } = getDiagramNodes(before).find(({ label }) => label === "b = 2");
    const press = () => view.press(view.findNode(id));
    press();
    assert.match(view.findNode(id).title.textContent, /Línea 2,/u);
    binding.update(after);
    press();
    assert.match(view.findNode(id).title.textContent, /Línea 4,/u);
    assert.deepEqual(opened, [2, 4]);
    binding.dispose();
});

test("al actualizar un dibujo se enlaza lo nuevo, se suelta lo retirado y lo demás sigue igual", () => {
    const before = modelOf("a = 1\nb = 2\n"), after = modelOf("a = 1\nnueva = 0\nb = 2\n");
    const view = fakeView(before), opened = [];
    const idOf = (model, label) => getDiagramNodes(model).find(node => node.label === label).id;
    const binding = bindDiagramInteractions({ view, diagram: before, onEntitySelect: entity => opened.push(entity?.label ?? null) });
    const [first, second] = ["a = 1", "b = 2"].map(label => view.nodes.get(idOf(before, label)));
    const written = [];
    first.setAttribute = name => written.push(name);
    // El dibujo conserva los dos elementos, con otro identificador el segundo.
    const added = view.createElement();
    view.nodes.clear();
    for (const [label, element] of [["a = 1", first], ["nueva = 0", added], ["b = 2", second]]) { view.nodes.set(idOf(after, label), element); }
    binding.update(after);
    for (const element of [added, second, first]) { view.press(element); }
    assert.deepEqual(opened, ["nueva = 0", "b = 2", "a = 1"]);
    assert.deepEqual(written, [], "Una figura que no cambia no se vuelve a describir");
    assert.match(added.getAttribute("aria-label"), /nueva = 0/u);
    // Al retirarla deja de responder: pulsar ahí es pulsar el fondo.
    view.nodes.clear();
    for (const [label, element] of [["a = 1", first], ["b = 2", second]]) { view.nodes.set(idOf(before, label), element); }
    binding.update(before);
    view.press({ closest: () => null });
    view.press(added);
    assert.deepEqual(opened.slice(3), [null, null]);
    assert.equal(added.getAttribute("data-clrs-identity-id"), null);
    binding.dispose();
    assert.equal(view.svgElement.listeners.size, 0);
});

test("en un dibujo por partes se enlaza lo que se monta y el foco mantiene cerca a sus vecinas", () => {
    const diagram = modelOf("a = 1\nb = 2\nc = 3\nd = 4\n");
    const view = fakeView(diagram);
    const all = new Map(view.nodes), owners = new Map([...all].map(([id, element]) => [element, { kind: "nodes", id }]));
    const kept = {};
    let announce, detailed = true;
    Object.assign(view, {
        isWindowed: () => true, isDetailed: () => detailed, hasNode: id => all.has(id), hasEdge: () => true,
        identify: element => owners.get(element) ?? null, keep: (reason, ids) => { kept[reason] = [...ids]; },
        onMounted(listener) { announce = listener; return () => { announce = null; }; }
    });
    const shown = [];
    view.viewport = { showNode: target => shown.push(target) };
    view.getNodeBox = id => id;
    view.nodes.clear();
    const opened = [];
    const binding = bindDiagramInteractions({ view, diagram, onEntitySelect: entity => opened.push(entity?.label ?? null) });
    const ids = getDiagramNodes(diagram).map(node => node.id);
    const edges = getDiagramEdges(diagram).filter(edge => edge.identity.editable).map(edge => edge.identity.modelId);
    // Sin nada a la vista, el tabulador entra por la primera pieza del programa.
    assert.deepEqual(kept.entrance, [edges[0]]);
    const at = label => ids[getDiagramNodes(diagram).findIndex(node => node.label === label)];
    const mount = id => {
        view.nodes.set(id, all.get(id));
        announce({ nodes: [id], edges: [], removed: [] });
        return all.get(id);
    };
    const b = mount(at("b = 2"));
    assert.match(b.getAttribute("aria-label"), /b = 2/u);
    assert.equal(b.getAttribute("tabindex"), "0");
    assert.deepEqual(kept.entrance, []);
    // Con el foco del teclado, la anterior y la siguiente quedan montadas y la vista lo sigue.
    const { listeners } = view.svgElement;
    view.svgElement.contains = element => owners.has(element);
    b.matches = () => true;
    listeners.get("focusin")({ target: b });
    assert.deepEqual(kept.focus, [at("a = 1"), at("b = 2"), at("c = 3")]);
    assert.deepEqual(shown, [at("b = 2")]);
    listeners.get("focusout")({ target: b, relatedTarget: b });
    assert.equal(kept.focus.length, 3, "Pasar a otra pieza no las suelta");
    listeners.get("focusout")({ target: b, relatedTarget: null });
    assert.deepEqual(kept.focus, []);
    // Al desmontarse deja de estar enlazada; vuelve a estarlo en otro momento.
    view.nodes.delete(at("b = 2"));
    announce({ nodes: [], edges: [], removed: [{ kind: "nodes", id: at("b = 2"), element: b }] });
    assert.equal(b.getAttribute("tabindex"), null);
    assert.deepEqual(kept.entrance, [edges[0]]);
    // De lejos no se enlaza nada, pero pulsar una figura la elige igual.
    detailed = false;
    const far = mount(at("d = 4"));
    assert.equal(far.getAttribute("tabindex"), null);
    view.press(far);
    assert.deepEqual(opened, ["d = 4"]);
    binding.dispose();
    assert.equal(announce, null);
});

test("la revisión de un dibujo se actualiza sin otro trabajo y la exportación la respeta", async () => {
    let drawings = 0;
    const session = createDiagramRenderSession({ async render() {
        drawings++;
        return createDiagramView();
    } });
    session.setDocumentVersion(1);
    await session.start({ model: modelOf("a = 1"), container: {}, documentVersion: 1, bindingId: 5 }).ready;
    session.setDocumentVersion(2);
    assert.equal(await session.exportSvg({ expectedDocumentVersion: 2, bindingId: 5 }), "<svg/>");
    await assert.rejects(session.exportSvg({ expectedDocumentVersion: 1, bindingId: 5 }));
    // Con código inválido el dibujo sigue a la vista, pero ya no representa al documento.
    session.setDocumentVersion(undefined);
    await assert.rejects(session.exportSvg({ expectedDocumentVersion: 2, bindingId: 5 }));
    assert.equal(drawings, 1);
    session.dispose();
});

test("al pasar a otro archivo el dibujo conserva su enlace hasta que llega el nuevo", () => {
    const store = new DiagramModelStore();
    const services = createServices({});
    const accept = (text, documentVersion) => store.acceptProjection({
        projection: readProjection(createSession(`C:/p/${documentVersion}.clrs`, text), services).presentation, sourceOrigin: null, documentVersion, wholeDocument: true
    });
    assert.equal(store.getState().model, null, "Hasta que responde el Host no hay nada que enseñar");
    store.startDocument(1);
    const first = accept("a = 1\n", 7);
    assert.deepEqual([first.bindingId, first.status], [1, "ready"]);
    store.startDocument(2);
    const waiting = store.getState();
    assert.deepEqual([waiting.bindingId, waiting.model === first.model, waiting.status], [1, true, "loading"], "Ni se redibuja ni se puede editar");
    const second = accept("si (\n", 1);
    assert.equal(second.bindingId, 2);
    assert.deepEqual([second.model, second.status], [null, "error"], "Un error no muestra el dibujo del archivo anterior ni uno vacío");
    assert.equal(second.errors[0].location.startLine, 1, "Lo que se explica en su lugar");
    // Con el cursor en una línea y sin diagrama no hay ninguna figura que señalar.
    assert.equal(findDiagramNodeAtLocation(second.model, second.errors[0].location), null);
    store.startDocument(3);
    assert.equal(store.rejectProjection({ documentVersion: 1, error: "Demasiado grande" }).bindingId, 3);
});
