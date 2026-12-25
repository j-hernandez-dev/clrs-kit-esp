import test from "node:test";
import assert from "node:assert/strict";

import { DiagramTests } from "../extension/controllers/DiagramTests.js";
import { toSingleLine } from "../extension/testing/TestMessages.js";
import { TestResultStore } from "../extension/testing/TestResultStore.js";
import { WebviewBridge } from "../frontend/src/extension/Bridge.js";
import { createEmptyExecutionTrace, describeExecutionStep, reduceExecutionTrace } from "../frontend/src/execution/ExecutionTraceState.js";
import { createTestOptions, describeTestStatus, getSelectedTest } from "../frontend/src/execution/DiagramTests.js";
import { ALL_DIAGRAM_SCOPE, findFunctionStart, hidesFunction } from "../frontend/src/navigation/DiagramNavigation.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";
import { createController, createServices, createSession } from "./support/DiagramHostHarness.js";

/**
 * Las pruebas de un archivo en el diagrama: qué lista se muestra, cuál se elige
 * y qué pasos llegan a la vista.
 */

const FILE = "C:/p/orden.prueba.clrs";
const SOURCE = [
    "incluir \"clrs.lib.tst\"", "incluir \"./cuenta.clrs\"", //  1, 2
    "CasosDoble()", "    retornar [[\"dos\", 2, 4], [\"tres\", 3, 7]]", //  3, 4
    "ProbarDoble(caso, n, esperado)", "    x = Doble(n)", "    AfirmarIgual(esperado, x)", //  5, 6, 7
    "ProbarCero()", "    AfirmarIgual(0, Doble(0))", //  8, 9
    "Auxiliar()", "    escribir 1" // 10, 11
].join("\n");
const INCLUDED = { "C:/p/cuenta.clrs": "Doble(n)\n    retornar n * 2\n" };

// Los pasos como los resume el proceso de las pruebas.
const FLOWS = [
    { kind: "enter", functionName: "ProbarDoble" }, { kind: "return", functionName: "ProbarDoble" },
    { kind: "enter", functionName: "Doble" }, { kind: "return", functionName: "Doble" }
];
const DOUBLE_STEPS = {
    locations: [[5, 1, 7, 29], [6, 5, 6, 16], [1, 1, 2, 18, 0], [2, 5, 2, 18, 0], [7, 5, 7, 29]], flows: FLOWS,
    steps: [[0, 0, 1, 1, 0], 1, [2, 2, 1, 2, 1], 3, [0, 3, 1, 2, 1], 4, [0, 1, 1, 1, 0]],
    isTruncated: false, sourceNames: ["cuenta.clrs", "orden.prueba.clrs"]
};
const createResult = (name, status, { caseIndex = null, caseName = null, message = null, steps = DOUBLE_STEPS } = {}) =>
    ({ name, title: name.replace("Probar", ""), caseIndex, caseName, status, message, steps });
const TWO = createResult("ProbarDoble", "passed", { caseIndex: 0, caseName: "dos" });
const THREE = createResult("ProbarDoble", "failed", { caseIndex: 1, caseName: "tres", message: "Se esperaba  7\nSe obtuvo    6" });
const THREE_PASSED = createResult("ProbarDoble", "passed", { caseIndex: 1, caseName: "tres" });
const ZERO = createResult("ProbarCero", "passed");

const show = ({ selected, tests }) => tests.map(({ id, label, status }) => `${id === selected ? "> " : ""}${label}: ${status}`);

/** La lista de un documento cuya versión se puede cambiar. */
function open({ filePath = FILE, source = SOURCE } = {}) {
    const store = new TestResultStore();
    const document = {
        filePath, documentUri: `file:///${filePath}`, version: 1,
        matchesExecutionTrace: ({ sourcePath, documentVersion }) => sourcePath === filePath &&
            (documentVersion == null || documentVersion === document.version)
    };
    const tests = new DiagramTests(store);
    const read = text => tests.update({ ast: parseSource(text).ast, sourceCode: text });
    const run = (results, { selection = null, isRunning = false } = {}) => {
        const executed = { sourcePath: filePath, documentVersion: document.version, selection };
        store.begin(executed);
        results.forEach(result => store.record(executed, result));
        if (!isRunning) { store.end(executed); }
        return show(tests.describe());
    };

    tests.start(document);
    if (tests.isActive) { read(source); }

    return { store, document, tests, read, run };
}

// La lista --------------------------------------------------------------------------------

test("un archivo de pruebas muestra las suyas antes de ejecutar; un programa, ninguna", () => {
    const { tests, read } = open();

    assert.deepEqual(tests.describe(null, { isInitial: true }), {
        isRunning: false, selected: "ProbarDoble", trace: null,
        tests: [
            { id: "ProbarDoble", name: "ProbarDoble", label: "Doble", status: "idle", message: null, hasSteps: false },
            { id: "ProbarCero", name: "ProbarCero", label: "Cero", status: "idle", message: null, hasSteps: false }
        ]
    });
    // Mientras se escribe no se sabe cuáles hay: siguen las que había.
    tests.update({ ast: null, sourceCode: `${SOURCE}\nProbarOtra(` });
    assert.equal(tests.describe().tests.length, 2);
    read(`${SOURCE}\nProbarCero()\n    AfirmarIgual(1, 1)`);
    assert.equal(tests.describe().tests.length, 2, "Un nombre repetido sale una vez");
    tests.update({ ast: null, sourceCode: " \n" });
    assert.deepEqual([tests.describe().tests, tests.describe().selected], [[], null]);

    assert.equal(open({ filePath: "C:/p/orden.clrs" }).tests.isActive, false);
    assert.equal(new DiagramTests().isActive, false);
});

test("los casos aparecen al ejecutar, en su orden, y se abre la primera que no pasa", () => {
    const { run } = open();

    assert.deepEqual(run([TWO], { isRunning: true }), ["> Doble · dos: passed", "Cero: idle"]);
    assert.deepEqual(run([THREE, TWO, ZERO]), ["Doble · dos: passed", "> Doble · tres: failed", "Cero: passed"]);
    for (const status of ["errored", "timed-out"]) {
        assert.deepEqual(run([TWO, THREE_PASSED, { ...ZERO, status }]).at(-1), `> Cero: ${status}`);
    }
    // Omitir no es fallar.
    assert.deepEqual(open().run([TWO, { ...ZERO, status: "skipped" }]), ["> Doble · dos: passed", "Cero: skipped"]);
});

test("la que elige una persona vale hasta la siguiente ejecución", () => {
    const { tests, run } = open();

    // Sin ejecutar también se puede elegir, y sigue mientras no falle ninguna.
    tests.choose("ProbarCero");
    assert.deepEqual(run([TWO], { isRunning: true }), ["Doble · dos: passed", "> Cero: idle"]);
    assert.deepEqual(run([TWO, THREE_PASSED, ZERO]).at(-1), "> Cero: passed");

    run([TWO, THREE, ZERO]);
    tests.choose("ProbarDoble#0");
    assert.deepEqual(show(tests.describe())[0], "> Doble · dos: passed");
    assert.deepEqual(run([TWO, THREE, ZERO])[1], "> Doble · tres: failed");
    tests.choose("no existe");
    assert.deepEqual(show(tests.describe())[1], "> Doble · tres: failed");
});

test("al corregir el programa se sigue viendo la misma prueba", () => {
    const { tests, document, run } = open();

    run([TWO, THREE, ZERO]);
    // Lo que se ejecutó ya no es lo que está escrito.
    document.version = 2;
    assert.deepEqual(show(tests.describe()), ["> Doble: idle", "Cero: idle"]);
    assert.deepEqual(run([TWO], { isRunning: true })[0], "> Doble · dos: passed");
    assert.deepEqual(run([TWO, THREE_PASSED, ZERO])[1], "> Doble · tres: passed");
});

test("ejecutar una sola desde el panel conserva las demás y muestra esa", () => {
    const { run } = open();

    run([TWO, THREE, ZERO]);
    assert.deepEqual(run([ZERO], { selection: [{ name: "ProbarCero", cases: null }] }),
        ["Doble · dos: passed", "Doble · tres: failed", "> Cero: passed"]);
    // De un solo caso, los otros tampoco se pierden.
    assert.deepEqual(run([], { selection: [{ name: "ProbarDoble", cases: [1] }], isRunning: true }), ["Doble · dos: passed", "> Cero: passed"]);
    assert.deepEqual(run([THREE], { selection: [{ name: "ProbarDoble", cases: [1] }] }),
        ["Doble · dos: passed", "> Doble · tres: failed", "Cero: passed"]);
});

test("al volver a un archivo se ve la misma prueba", () => {
    const { tests, document, read, run } = open();

    run([TWO, THREE, ZERO]);
    tests.choose("ProbarCero");
    tests.start({ filePath: "C:/p/cuenta.clrs", documentUri: "file:///C:/p/cuenta.clrs" });
    assert.equal(tests.isActive, false);
    tests.start(document);
    read(SOURCE);
    assert.deepEqual(show(tests.describe()).at(-1), "> Cero: passed");
});

// Los resultados ----------------------------------------------------------------------------

test("los pasos sólo se envían cuando cambian", () => {
    const { tests, run } = open();

    run([TWO, THREE, ZERO]);
    const { trace } = tests.describe(null, { isInitial: true });
    assert.deepEqual([trace.isTest, trace.status, trace.truncated, trace.steps.length], [true, "error", false, 7]);
    assert.deepEqual(trace.steps[2], {
        index: 2, location: { startLine: 1, startColumn: 1, endLine: 2, endColumn: 18, sourceIndex: 0 }, sourceName: "cuenta.clrs",
        flow: { kind: "enter", contextId: 1, frameId: 2, parentFrameId: 1, functionName: "Doble" }
    });
    assert.equal("trace" in tests.describe(), false);
    tests.choose("ProbarCero");
    assert.equal(tests.describe().trace.status, "correct");
    // Ejecutar otra vez da otros pasos, aunque sean iguales.
    run([ZERO]);
    assert.equal("trace" in tests.describe(), false);
    assert.notEqual(tests.describe(null, { isInitial: true }).trace.traceId, trace.traceId);
});

test("cada resultado explica en una línea por qué no pasó", () => {
    const { tests, run } = open({ source: `incluir "clrs.lib.tst"\n${"ABCDE".split("").map(name => `Probar${name}()\n    AfirmarIgual(1, 1)\n`).join("")}` });

    run([
        createResult("ProbarA", "failed", { message: "Se esperaba  [1, 2]\nSe obtuvo    [2, 1]\nPrimera diferencia: posición 0, se esperaba 1 y se obtuvo 2." }),
        createResult("ProbarB", "skipped", { message: "falta decidir" }), createResult("ProbarC", "skipped", { message: "" }),
        createResult("ProbarD", "passed", { steps: null }), createResult("ProbarE", "errored", { message: "Se detuvo.", steps: null })
    ]);

    assert.deepEqual(tests.describe().tests.map(({ message, hasSteps }) => [message, hasSteps]), [
        ["Se esperaba [1, 2] y se obtuvo [2, 1]. Primera diferencia: posición 0, se esperaba 1 y se obtuvo 2.", true],
        ["Omitida: falta decidir", true], ["Prueba omitida.", true],
        ["Sus pasos no se guardaron, porque las pruebas de este archivo dan demasiados. Para verlos, ejecuta sólo esta prueba desde el panel de pruebas.", false],
        ["Se detuvo.", false]
    ]);
    assert.equal(toSingleLine("No se pudo cargar el programa.\nSe buscaba  3\nEn          [1, 2]"), "No se pudo cargar el programa. Se buscaba 3 en [1, 2].");
});

test("un programa que no se pudo ejecutar dice cómo terminó, sin inventar resultados", () => {
    const { tests, run } = open();
    const execution = status => ({ traceId: "execution-7", sourcePath: FILE, documentVersion: 1, status });

    assert.deepEqual([tests.describe(execution("running")).isRunning, tests.describe(execution("running")).trace], [true, undefined]);
    const { isRunning, trace } = tests.describe(execution("error"));
    assert.deepEqual([isRunning, trace], [false, { traceId: "execution-7", isTest: true, status: "error", steps: [], truncated: false, maxSteps: 0 }]);
    assert.equal("trace" in tests.describe(execution("error")), false);
    // La de otro archivo, o de otra revisión, no dice nada de este.
    assert.equal(tests.describe({ ...execution("running"), sourcePath: "C:/p/otro.prueba.clrs" }).isRunning, false);
    assert.equal(tests.describe({ ...execution("running"), documentVersion: 9 }).isRunning, false);
    run([ZERO]);
    assert.equal(tests.describe(execution("error"), { isInitial: true }).trace.status, "correct");
});

test("un resultado de otra revisión no se mezcla, y los archivos viejos dejan sitio", () => {
    const { store, document } = open();
    const changes = [];
    const before = { sourcePath: FILE, documentVersion: 1 };

    store.begin(before);
    document.version = 2;
    store.begin({ ...before, documentVersion: 2 });
    store.record(before, ZERO);
    assert.deepEqual(store.getSnapshot("c:\\p\\orden.prueba.clrs").results, []);

    const heavy = { ...ZERO, steps: { ...DOUBLE_STEPS, steps: Array(400000).fill(0) } };
    const subscription = store.subscribe(sourcePath => changes.push(sourcePath));
    store.subscribe(() => { throw new Error("vista rota"); });
    for (const name of ["a", "b", "c"]) {
        const run = { sourcePath: `C:/p/${name}.prueba.clrs`, documentVersion: 1 };
        store.begin(run);
        store.record(run, heavy);
        // Repetir una prueba no cuenta sus pasos dos veces.
        store.record(run, heavy);
    }
    assert.deepEqual([FILE, "C:/p/a.prueba.clrs", "C:/p/b.prueba.clrs", "C:/p/c.prueba.clrs"].map(path => store.getSnapshot(path)?.results.length ?? null),
        [null, null, 1, 1]);
    assert.ok(changes.includes(FILE), "Se avisa de lo que se olvida");
    subscription.dispose();
    store.dispose();
    assert.equal(store.getSnapshot("C:/p/c.prueba.clrs"), null);
});

// El controlador ------------------------------------------------------------------------------

const settle = () => new Promise(resolve => setTimeout(resolve, 60));

async function openDiagram(path = FILE, source = SOURCE) {
    const services = createServices({ [path]: source, ...INCLUDED });
    const session = createSession(path, source);
    const traces = new ExecutionTraceService();
    const store = new TestResultStore();

    session.matchesExecutionTrace = ({ sourcePath, documentVersion }) => sourcePath === path &&
        (documentVersion == null || documentVersion === session.version);
    store.follow(traces);
    const context = createController(session, services, { controller: { executionTraceService: traces, testResultStore: store } });
    await context.send({ type: "webview-ready" });

    return {
        ...context, session, store,
        sent: type => context.posted.filter(message => message.type === type),
        start: () => traces.start({ sourcePath: path, documentVersion: session.version }).traceId,
        accept: (id, event) => traces.accept(id, event)
    };
}

test("▶ lleva sus resultados al diagrama según terminan, y la vista elige cuál ver", async () => {
    const { session, start, accept, sent, last, send } = await openDiagram();

    assert.deepEqual(show(last("diagram-tests")), ["> Doble: idle", "Cero: idle"]);
    assert.deepEqual([sent("diagram-tests").length, last("diagram-tests").trace], [1, null]);

    const id = start();
    await settle();
    assert.equal(last("diagram-tests").isRunning, true);
    for (const result of [TWO, THREE, ZERO]) { accept(id, { type: "test", result }); }
    accept(id, { type: "end", status: "error" });
    await settle();
    // Lo que llega seguido se envía junto.
    assert.equal(sent("diagram-tests").length, 3);
    const { isRunning, trace, ...tests } = last("diagram-tests");
    assert.deepEqual([isRunning, show(tests)], [false, ["Doble · dos: passed", "> Doble · tres: failed", "Cero: passed"]]);
    // Un paso del archivo incluido no tiene figura en este diagrama.
    assert.deepEqual([trace.steps[1].location.startLine, trace.steps[2].location, trace.steps[2].sourceName], [6, null, "cuenta.clrs"]);
    assert.deepEqual([sent("execution-trace"), sent("execution-event")], [[], []]);

    await send({ type: "select-test", documentVersion: session.version, testId: "ProbarCero" });
    assert.deepEqual([show(last("diagram-tests")).at(-1), last("diagram-tests").trace.status], ["> Cero: passed", "correct"]);
    const { value } = await send({ type: "select-test", documentVersion: session.version - 1, testId: "ProbarDoble#0" });
    assert.equal(value.reason, "stale-document");

    // Al editar se envía todo de nuevo, y no queda ningún resultado.
    session.edit(SOURCE.replace("ProbarCero", "ProbarNada"));
    await send({ type: "webview-ready" });
    assert.deepEqual([show(last("diagram-tests")), last("diagram-tests").trace], [["> Doble: idle", "Nada: idle"], null]);
});

test("en un programa el diagrama sigue recibiendo su traza, sin lista", async () => {
    const { start, accept, sent } = await openDiagram("C:/p/orden.clrs");
    const id = start();

    accept(id, { type: "location", location: { startLine: 6, startColumn: 5 } });
    accept(id, { type: "end", status: "correct" });
    await settle();
    assert.deepEqual(sent("execution-event").map(({ event }) => event.type), ["start", "steps", "end"]);
    assert.deepEqual(sent("diagram-tests"), []);
});

// La vista ------------------------------------------------------------------------------------

test("el canal valida la lista, y la vista pide otra prueba con su revisión", async () => {
    const posted = [];
    const received = [];
    const bridge = new WebviewBridge({
        eventTarget: null, acquireVsCodeApi: () => ({ postMessage: message => posted.push(message) }), logger: { warn() {}, error() {} }
    });
    const message = {
        type: "diagram-tests", documentVersion: 4, isRunning: false, selected: "ProbarA",
        tests: [{ id: "ProbarA", name: "ProbarA", label: "A", status: "passed", message: null, hasSteps: true }]
    };
    const encode = value => createVisualizationMessage("diagram", "host_to_webview", value);

    bridge.connect({ onTests: value => received.push(value) });
    await bridge.handleMessage({ data: encode(message) });
    assert.deepEqual(received, [], "Sin modelo no hay a qué aplicarla");
    assert.equal(bridge.requestTestSelection("ProbarA"), false);
    await bridge.handleMessage({ data: encode({ type: "diagram-model", documentVersion: 4, sourceOrigin: null, wholeDocument: true, selection: null,
        projection: { status: "error", model: null, errors: [], semanticDiagnostics: [] } }) });
    await bridge.handleMessage({ data: encode(message) });
    await bridge.handleMessage({ data: encode({ ...message, documentVersion: 3 }) });
    assert.deepEqual(received, [message]);
    assert.equal(bridge.requestTestSelection("ProbarA"), true);
    assert.deepEqual(decodeVisualizationMessage("diagram", "webview_to_host", posted.at(-1)), { type: "select-test", documentVersion: 4, testId: "ProbarA" });

    for (const invalid of [
        { selected: 3 }, { isRunning: "no" }, { tests: null }, { trace: {} }, { extra: 1 },
        { tests: [{ ...message.tests[0], status: "otro" }] }, { tests: [{ ...message.tests[0], message: 1 }] }
    ]) {
        assert.throws(() => encode({ ...message, ...invalid }), { code: "WEBVIEW_PAYLOAD" }, JSON.stringify(invalid));
    }
    assert.throws(() => createVisualizationMessage("diagram", "webview_to_host", { type: "select-test", documentVersion: 4, testId: "" }), { code: "WEBVIEW_PAYLOAD" });
});

test("cada opción lleva su símbolo y su estado", () => {
    const options = createTestOptions(["idle", "passed", "failed", "errored", "timed-out", "skipped"]
        .map(status => ({ id: status, label: "A", status })));

    assert.deepEqual(options.map(({ mark, detail, className }) => `${mark} ${detail} ${className}`), [
        "○ Sin ejecutar test-idle", "✓ Pasó test-passed", "✕ Falló test-failed", "✕ Error test-errored",
        "✕ Tiempo agotado test-timed-out", "○ Omitida test-skipped"
    ]);
    assert.equal(describeTestStatus({ status: "failed" }), "Falló");
    assert.equal(getSelectedTest(null), null);
    assert.equal(getSelectedTest({ selected: null, tests: [] }), null);
    assert.equal(getSelectedTest({ selected: "b", tests: [{ id: "a" }, { id: "b" }] }).id, "b");
});

const model = build(parseSource(SOURCE).ast);

test("se sabe dónde empieza la función de una prueba y si el filtro la oculta", () => {
    const { id } = model.subgraphs.find(({ title }) => title === "ProbarCero");

    assert.equal(findFunctionStart(model, "ProbarCero").label, "ProbarCero()");
    assert.equal(findFunctionStart(model, "NoExiste"), null);
    assert.deepEqual([hidesFunction(model, ALL_DIAGRAM_SCOPE, "ProbarDoble"), hidesFunction(model, id, "ProbarDoble"), hidesFunction(model, id, "ProbarCero")],
        [false, true, false]);
});

/** Lo que se reproduce de un resultado, como lo recibe la vista. */
function play(result) {
    const { tests, run } = open();
    run([result]);
    const { trace } = tests.describe(null, { isInitial: true });
    const localized = { ...trace, steps: trace.steps.map(step => step.location?.sourceIndex == null ? step : { ...step, location: null }) };
    const playback = createDiagramPlaybackTrace(model, reduceExecutionTrace(createEmptyExecutionTrace(), { type: "execution-trace", trace: localized }));

    return {
        failed: playback.lastStepFailed,
        rows: playback.steps.map(step => {
            const node = findDiagramExecutionNode(model, step);
            return [node?.label ?? null, describeExecutionStep(step, node)];
        })
    };
}

test("una prueba se reproduce desde su función hasta donde terminó", () => {
    const opening = [
        ["ProbarDoble(caso, n, esperado)", "Entrando a ProbarDoble"], ["x = Doble(n)", "Asignando x = Doble(n)"],
        ["x = Doble(n)", "Ejecutando cuenta.clrs"], ["x = Doble(n)", "Ejecutando cuenta.clrs"],
        ["AfirmarIgual(esperado, x)", "Llamando a AfirmarIgual(esperado, x)"]
    ];

    // Ni el Inicio ni el Fin del flujo global: la llama la biblioteca.
    assert.deepEqual(play(TWO), { failed: false, rows: [...opening, ["Fin", "Saliendo de ProbarDoble"]] });
    // Al fallar o al omitirla no se llega al final de su función.
    assert.deepEqual(play(THREE), { failed: true, rows: opening });
    assert.deepEqual(play({ ...TWO, status: "skipped" }), { failed: false, rows: opening });
    assert.deepEqual(play({ ...TWO, steps: null }), { failed: false, rows: [] });
});
