import test from "node:test";
import assert from "node:assert/strict";
import { guiDapHarness } from "./fixtures/gui/GuiDapHarness.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { findDiagramNodeAtLocation, getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { highlightDiagramExecution } from "../frontend/src/interaction/DiagramDomInteraction.js";
import { createEmptyExecutionTrace, describeExecutionStep, reduceExecutionTrace } from "../frontend/src/execution/ExecutionTraceState.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";
import { scenarioNamed, scenarioSource } from "./fixtures/gui/ScenarioRunner.js";
import {
    createDiagramPlaybackTrace,
    findDiagramExecutionNode
} from "../src/diagram/execution/DiagramExecutionProjection.js";
import { createDiagramView } from "./support/DiagramViewDouble.js";

const GUI = 'incluir "clrs.lib.gui"';
const base = ['Principal()', '    VentanaAplicacion("v", "Traza")', '    CampoEntrada("e")',
    '    Contener("v", "e")', '    Mostrar("v")', '    DialogoArchivo("f")', '    Conectar("e", "cambio", CAMBIO)'];
const flows = f => f.snapshot().steps.filter(step => step.flow);
const last = f => f.snapshot().steps.at(-1);
const waitKind = (f, kind) => f.wait(() => last(f)?.flow?.kind === kind);
async function close(f) { await f.action({ type: "close" }); const result = await f.completion; assert.equal(result.code, 0, result.stderr); }

function normalizePlayback(
    model,
    steps,
    status = "running",
    options = {}
) {
    const trace = createDiagramPlaybackTrace(
        model,
        {
            traceId: options.traceId ?? "test-trace",
            status,
            steps,
            truncated: options.truncated === true
        }
    );

    return {
        trace,
        nodes: trace.steps.map(step =>
            findDiagramExecutionNode(model, step)
        )
    };
}

function viewOf(diagram) {
    return createDiagramView({ nodes: new Map(getDiagramNodes(diagram).map(node => {
        const classes = new Set(["node"]);
        return [node.id, { setAttribute() {}, removeAttribute() {}, classList: {
            add: (...values) => values.forEach(value => classes.add(value)),
            remove: (...values) => values.forEach(value => classes.delete(value)), contains: value => classes.has(value)
        } }];
    })) });
}

test("GUI diagramador: ejecución sin DAP conserva espera, entrada, retorno y reproducción sin figuras nuevas", { timeout: 15000 }, async t => {
    const source = [GUI, 'AUX(valor)', '    retornar valor', 'CAMBIO(id, texto)', '    copia = AUX(texto)',
        '    ruta = AbrirArchivo("f", "v")', '    escribir copia, ruta', ...base].join("\n");
    const model = build(parseSource(source).ast), before = JSON.stringify(model);
    const f = await guiDapHarness(source, { debug: false }); t.after(() => f.dispose());
    await waitKind(f, "idle");
    assert.equal(last(f).location, null);
    assert.match(describeExecutionStep(last(f)), /ventana permanece abierta/);
    await f.action({ type: "text", value: "evento" }); await waitKind(f, "wait");
    const wait = last(f);
    assert.equal(wait.location.startLine, 6);
    assert.equal(findDiagramNodeAtLocation(model, wait.location).type, "process");
    assert.match(describeExecutionStep(wait), /cuadro de diálogo/);
    const entry = flows(f).find(s => s.flow.kind === "enter" && s.flow.functionName === "CAMBIO");
    assert.equal(entry.location.startLine, 4);
    assert.ok(Number.isSafeInteger(entry.flow.frameId));
    const returned = flows(f).find(s => s.flow.kind === "return" && s.flow.functionName === "AUX");
    assert.equal(returned.location.startLine, 5, "El retorno vuelve a la llamada sintáctica, no a Conectar");
    const auxiliaryEntry = flows(f).find(s =>
        s.flow.kind === "enter" &&
        s.flow.functionName === "AUX"
    );
    assert.equal(
        auxiliaryEntry.flow.parentFrameId,
        entry.flow.frameId
    );
    assert.equal(
        returned.flow.frameId,
        auxiliaryEntry.flow.frameId
    );
    assert.equal(
        returned.flow.parentFrameId,
        entry.flow.frameId
    );
    await f.action({ type: "dialog", value: "/archivo.clrs" }); await waitKind(f, "idle");
    assert.ok(flows(f).some(s => s.flow.kind === "resume" && s.location.startLine === 6));
    await close(f);
    const trace = f.snapshot();
    const mainCall = getDiagramNodes(model).find(node => node.synthetic && node.reference?.name === "Principal");
    const globalStart = getDiagramNodes(model).find(node =>
        node.type === "start" && node.label === "Inicio"
    );
    const playback = createDiagramPlaybackTrace(
        model,
        trace
    );
    const resolved = playback.steps.map(step =>
        findDiagramExecutionNode(model, step)
    );
    assert.ok(resolved.some(node => node?.id === mainCall.id), "La marca automática alcanza la llamada Principal sintética");
    const mainEntry = trace.steps.find(step => step.flow?.kind === "enter" && step.flow.functionName === "Principal");
    assert.equal(findDiagramExecutionNode(model, mainEntry).type, "start", "La entrada sigue señalando la declaración");
    assert.equal(trace.debug, null);
    const view = viewOf(model);
    for (let activeIndex = 0; activeIndex < playback.steps.length; activeIndex++) {
        highlightDiagramExecution({ view, diagram: model, steps: playback.steps,
            resolvedNodes: resolved, activeIndex, status: playback.status });
    }
    assert.ok(view.findNode(mainCall.id).classList.contains("clrs-diagram-execution-visited"));
    assert.ok(view.findNode(globalStart.id)
        .classList.contains("clrs-diagram-execution-visited"));
    assert.equal(JSON.stringify(model), before);
    assert.ok(getDiagramNodes(model).every(node => ["start", "return", "call", "process", "write"].includes(node.type)));
    const waitIndex = trace.steps.indexOf(
        trace.steps.find(s => s.flow?.kind === "wait")
    );
    const waiting = normalizePlayback(
        model,
        trace.steps.slice(0, waitIndex + 1)
    );
    const active = highlightDiagramExecution({ view, diagram: model,
        steps: waiting.trace.steps, resolvedNodes: waiting.nodes,
        activeIndex: waiting.trace.steps.length - 1, status: "running",
        presentationState: waiting.trace.presentationState });
    assert.ok(view.findNode(active.id).classList.contains("clrs-diagram-execution-waiting"));
    assert.ok(![...view.nodes.values()].some(e => e.classList.contains("clrs-diagram-execution-live")));
    const idleIndex = trace.steps.findIndex(s => s.flow?.kind === "idle");
    const idle = normalizePlayback(
        model,
        trace.steps.slice(0, idleIndex + 1)
    );
    assert.equal(highlightDiagramExecution({ view, diagram: model,
        steps: idle.trace.steps, resolvedNodes: idle.nodes,
        activeIndex: idle.trace.steps.length - 1,
        presentationState: idle.trace.presentationState }), null);
    assert.ok(![...view.nodes.values()].some(e => e.classList.contains("clrs-diagram-execution-active")));
    assert.ok(view.findNode(idle.nodes.at(-1).id)
        .classList.contains("clrs-diagram-execution-visited"));
    assert.doesNotMatch(JSON.stringify(trace.steps), /Gtk|GObject|provider|parameters|locals/);
});

test("GUI diagramador: cada paso de un programa con todos los componentes tiene su figura", { timeout: 60000 }, async t => {
    const source = await scenarioSource(scenarioNamed("library-inventory")), model = build(parseSource(source).ast);
    const f = await guiDapHarness(source, { debug: false }); t.after(() => f.dispose());
    assert.equal((await f.completion).code, 0, f.stderr);
    const { steps } = createDiagramPlaybackTrace(model, f.snapshot());
    assert.ok(steps.length > 400);
    assert.deepEqual(steps.filter(step => step.location && !findDiagramExecutionNode(model, step)), []);
});

test("GUI diagramador: callback durante un diálogo devuelve el foco al flujo suspendido", { timeout: 15000 }, async t => {
    const source = [GUI, 'CAMBIO(id, texto)', '    escribir texto', ...base,
        '    ruta = AbrirArchivo("f", "v")', '    escribir "CONTINUADO"', '    Cerrar("v")'].join("\n");
    const f = await guiDapHarness(source, { debug: false }); t.after(() => f.dispose());
    await waitKind(f, "wait"); const suspended = last(f);
    await f.action({ type: "text", value: "durante" });
    await f.wait(() => f.stdout.includes("durante") && flows(f).some(s => s.flow.kind === "return" && s.flow.functionName === "CAMBIO"));
    await waitKind(f, "wait");
    assert.equal(last(f).flow.contextId, suspended.flow.contextId);
    assert.deepEqual(last(f).location, suspended.location);
    assert.equal(f.stdout.includes("CONTINUADO"), false);
    await f.action({ type: "dialog", value: "/seleccion" });
    assert.equal((await f.completion).code, 0);
    assert.match(f.stdout, /CONTINUADO/);
});

test("GUI diagramador: callbacks solapados reanudan su contexto y preservan la espera restante", { timeout: 15000 }, async t => {
    const source = [GUI, 'CAMBIO(id, texto)', '    ruta = AbrirArchivo("f", "v")', '    escribir texto, ruta', ...base].join("\n");
    const f = await guiDapHarness(source, { debug: false }); t.after(() => f.dispose());
    await waitKind(f, "idle");
    await f.action({ type: "text", value: "primero" }); await waitKind(f, "wait"); const first = last(f).flow.contextId;
    await f.action({ type: "text", value: "segundo" });
    await f.wait(() => last(f)?.flow?.kind === "wait" && last(f).flow.contextId !== first);
    const second = last(f).flow.contextId;
    await f.action({ type: "dialog", index: 1, value: "/segundo" });
    await f.wait(() => f.stdout.includes("segundo") && last(f)?.flow?.kind === "wait" && last(f).flow.contextId === first);
    assert.ok(flows(f).some(s => s.flow.kind === "resume" && s.flow.contextId === second));
    assert.equal(f.stdout.includes("primero"), false);
    await f.action({ type: "dialog", value: "/primero" }); await waitKind(f, "idle");
    await close(f);
});

test("GUI diagramador: pausa y reanudación DAP se conservan en el historial", { timeout: 15000 }, async t => {
    const f = await guiDapHarness([GUI, 'CAMBIO(id, texto)', '    escribir texto', ...base].join("\n")); t.after(() => f.dispose());
    await waitKind(f, "idle"); f.request("pause"); await waitKind(f, "paused");
    assert.match(describeExecutionStep(last(f)), /depurador/);
    f.request("continue"); await waitKind(f, "idle");
    await close(f);
    assert.ok(flows(f).some(s => s.flow.kind === "paused"));
});

test("GUI diagramador: transporte incremental, snapshots, límites y datos mínimos de flujo", () => {
    assert.equal(describeExecutionStep({ flow: { kind: "enter", contextId: 1 } }), "Entrando a una función CLRS");
    assert.equal(describeExecutionStep({ flow: { kind: "return", contextId: 1 } }), "Saliendo de una función CLRS");
    const service = new ExecutionTraceService({ maxSteps: 3 });
    let state = createEmptyExecutionTrace(); const batches = [];
    service.subscribe(event => { batches.push(event); state = reduceExecutionTrace(state, { type: "execution-event", event }); });
    const trace = service.start({ sourcePath: "gui.clrs" });
    const location = { startLine: 1, startColumn: 1 };
    assert.equal(service.accept(trace.traceId, { type: "gui-flow", location, flow: { kind: "inventado", contextId: 1 } }), false);
    service.accept(trace.traceId, { type: "location", location, flow: {
        kind: "statement", contextId: 1,
        frameId: 7, parentFrameId: 6,
        native: { Gtk: 1 }
    } });
    service.accept(trace.traceId, { type: "gui-flow", location, flow: { kind: "wait", contextId: 1, reason: "dialog" } });
    service.accept(trace.traceId, { type: "gui-flow", location: null, flow: { kind: "idle", contextId: 1, reason: "windows" } });
    service.accept(trace.traceId, { type: "gui-flow", location, flow: { kind: "resume", contextId: 1 } });
    assert.equal(state.truncated, true); assert.equal(state.steps.length, 3);
    assert.doesNotMatch(JSON.stringify(state), /native|Gtk/);
    assert.deepEqual(state.steps[0].flow, {
        kind: "statement",
        contextId: 1,
        frameId: 7,
        parentFrameId: 6
    });
    const snap = service.getSnapshot();
    assert.deepEqual(state.steps, reduceExecutionTrace(null, { type: "execution-trace", trace: snap }).steps);
    let batched = reduceExecutionTrace(null, { type: "execution-event", event: batches[0] });
    batched = reduceExecutionTrace(batched, { type: "execution-event", event: { type: "steps", traceId: trace.traceId, steps: snap.steps } });
    assert.deepEqual(batched.steps, state.steps);
    snap.steps[0].flow.contextId = 9;
    snap.steps[0].flow.frameId = 99;
    assert.equal(service.getSnapshot().steps[0].flow.contextId, 1);
    assert.equal(service.getSnapshot().steps[0].flow.frameId, 7);
    assert.equal(reduceExecutionTrace(state, { type: "execution-event", event: { type: "end", traceId: "vieja", status: "error" } }), state);
});

test("GUI diagramador: esperar, fallar y limpiar cambian el estado de la figura sin tocar su trazo", () => {
    const model = build(parseSource('Principal()\n    Ventana("v", "Ejemplo")').ast);
    const view = viewOf(model);
    const location = { startLine: 2, startColumn: 5 };
    const node = findDiagramNodeAtLocation(model, location);
    const element = view.findNode(node.id);
    const attributes = new Map();
    element.setAttribute = (name, value) => attributes.set(name, value);
    element.removeAttribute = name => attributes.delete(name);
    const steps = [{ location, flow: { kind: "wait", contextId: 1 } }];
    highlightDiagramExecution({ view, diagram: model, steps, activeIndex: 0, status: "running" });
    assert.equal(attributes.get("data-clrs-contour"), "execution-waiting");
    assert.ok(element.classList.contains("clrs-diagram-execution-waiting"));
    highlightDiagramExecution({ view, diagram: model, steps, activeIndex: 0, status: "error" });
    assert.equal(attributes.get("data-clrs-contour"), "execution-error");
    assert.ok(element.classList.contains("clrs-diagram-execution-error"));
    assert.ok(!element.classList.contains("clrs-diagram-execution-waiting"));
    highlightDiagramExecution({ view, diagram: model });
    assert.deepEqual([...attributes], []);
    assert.ok(!element.classList.contains("clrs-diagram-execution-active"));
});
