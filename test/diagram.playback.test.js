import test from "node:test";
import assert from "node:assert/strict";
import { createDiagramPlaybackAnimation, DIAGRAM_PLAYBACK_ARRIVAL, getDiagramPlaybackDuration } from "../frontend/src/execution/DiagramPlaybackAnimation.js";
import { presentDiagramStates } from "../frontend/src/presentation/DiagramStatePresenter.js";
import { createDiagramView } from "./support/DiagramViewDouble.js";

import {
    createDiagramPlaybackTrace,
    findDiagramExecutionNode,
    projectDiagramExecutionEdges,
    relocateDiagramPlaybackStep
} from "../src/diagram/execution/DiagramExecutionProjection.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { createDiagramModelPacket, restoreDiagramModel } from "../src/diagram/model/DiagramModelPacket.js";
import { findDiagramNodeAtLocation, getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { focusDiagram } from "../frontend/src/navigation/DiagramNavigation.js";
import { describeExecutionStep } from "../frontend/src/execution/ExecutionTraceState.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";

const SOURCE = [
    "Avisar(n)", //                   1
    "    escribir n", //              2
    "Fallar(A)", //                   3
    "    escribir A[9][1]", //        4
    "Principal()", //                 5
    "    para i = 1 hasta 2", //      6
    "        Avisar(i)", //           7
    "    Fallar(A)", //               8
    "    escribir \"Listo\"" //       9
].join("\n");
const model = build(parseSource(SOURCE).ast);
const scope = title => focusDiagram(model, model.subgraphs.find(graph => graph.title === title).id);

const at = line => ({ startLine: line, startColumn: [1, 3, 5].includes(line) ? 1 : line === 7 ? 9 : 5 });
const statement = (line, frameId) => ({ type: "location", location: at(line), ...(frameId ? { flow: { kind: "statement", contextId: 1, frameId } } : {}) });
const flow = (kind, line, functionName, frameId, parentFrameId) => ({ type: "execution-flow", location: at(line),
    flow: { kind, contextId: 1, functionName, frameId, ...(parentFrameId ? { parentFrameId } : {}) } });

// Los eventos que emite el runtime de consola, en su orden: `para` prepara o
// actualiza su variable y después evalúa la condición.
const step = column => ({ type: "location", location: { startLine: 6, startColumn: column } });
const loop = [2, 3].flatMap(frame => [step(frame === 2 ? 14 : 22), step(22), statement(7),
    flow("enter", 1, "Avisar", frame, 1), statement(2), flow("return", 5, "Avisar", frame, 1)]);
const opening = [statement(5), flow("enter", 5, "Principal", 1), ...loop, step(22), step(22),
    statement(8), flow("enter", 3, "Fallar", 4, 1), statement(4)];
const unwinding = [flow("return", 5, "Fallar", 4, 1), flow("return", 5, "Principal", 1)];
const finishing = [flow("return", 5, "Fallar", 4, 1), statement(9), flow("return", 5, "Principal", 1)];

function play(events, status = "running", diagram = model) {
    const service = new ExecutionTraceService();
    const { traceId } = service.start({ sourcePath: "p.clrs", debug: true });
    for (const event of events) { assert.equal(service.accept(traceId, event), true); }
    const trace = createDiagramPlaybackTrace(diagram, { ...service.getSnapshot(), status });
    const nodes = trace.steps.map(step => findDiagramExecutionNode(diagram, step));
    return { ...trace, nodes, labels: nodes.map(node => node?.label ?? null) };
}

test("un fallo conserva el Fin de las funciones que ya habían terminado", () => {
    const running = play(opening);
    const failed = play([...opening, ...unwinding], "error");
    assert.equal(running.labels.filter(label => label === "Fin").length, 2);
    assert.deepEqual(failed.labels, running.labels);
    assert.equal(failed.labels.at(-1), "Salida A[9][1]");
    assert.equal(failed.lastStepFailed, true);
    // El último paso falló: no es un «Retorno de Principal».
    assert.equal(describeExecutionStep(failed.steps.at(-1)), "");
    // Interrumpir deshace los marcos igual, pero nada falló.
    const cancelled = play([...opening, ...unwinding], "cancelled");
    assert.deepEqual(cancelled.labels, running.labels);
    assert.equal(cancelled.lastStepFailed, false);
});

test("lo ya mostrado no cambia al llegar más pasos ni al terminar", () => {
    for (const [events, status] of [[[...opening, ...finishing], "correct"], [[...opening, ...unwinding], "error"]]) {
        const complete = play(events, status).labels;
        for (let count = 0; count <= opening.length; count++) {
            const { labels } = play(events.slice(0, count));
            assert.deepEqual(labels, complete.slice(0, labels.length), `${status}, ${count} eventos`);
        }
    }
    assert.deepEqual(play([...opening, ...finishing], "correct").labels.slice(-5), ["Salida A[9][1]", "Fin", "Salida \"Listo\"", "Fin", "Fin"]);
});

test("pausar en el depurador no repite el paso donde se detuvo", () => {
    const pause = line => [{ type: "stopped", reason: "breakpoint", location: at(line), state: {} }, { type: "continued" }];
    const events = [statement(5, 1), flow("enter", 5, "Principal", 1), statement(6, 1), statement(7, 1),
        flow("enter", 1, "Avisar", 2, 1), statement(2, 2), flow("return", 7, "Avisar", 2, 1), statement(6, 1), statement(6, 1), statement(8, 1)];
    const expected = play(events);
    for (let index = 1; index < events.length; index++) {
        const stopped = [...events.slice(0, index + 1), ...pause(events[index].location.startLine)];
        const paused = play(stopped.slice(0, -1));
        assert.equal(paused.presentationState.flow.kind, "paused");
        assert.equal(play(stopped).presentationState, null, "Al continuar deja de estar en pausa");
        const { steps, labels } = play([...stopped, ...events.slice(index + 1)]);
        assert.deepEqual(labels, expected.labels, `Pausa tras el evento ${index}`);
        assert.deepEqual(steps.map(step => step.presentation.frameId), expected.steps.map(step => step.presentation.frameId));
    }
    // Una sentencia repetida por un ciclo sí es otro paso, también tras pausar.
    const twice = [...events.slice(0, 3), ...pause(6), statement(6, 1)];
    assert.equal(play(twice).steps.length, play(events.slice(0, 3)).steps.length + 1);
    // Una espera recupera su estado al continuar.
    const waiting = [...events.slice(0, 4), { type: "gui-flow", location: at(7), flow: { kind: "wait", contextId: 1, frameId: 1, reason: "dialog" } }];
    assert.equal(play([...waiting, ...pause(7)]).presentationState.flow.kind, "wait");
    assert.equal(play([...waiting, ...pause(7)]).steps.length, play(waiting).steps.length);
});

test("al aislar una función su entrada es un solo paso", () => {
    const { labels, steps } = play([...opening, ...finishing], "correct", scope("Principal"));
    assert.deepEqual(labels.slice(0, 3), ["Principal()", "Para i = 1 hasta 2", "i <= 2"]);
    assert.equal(steps[0].presentation.kind, "function-entry");
    assert.equal(labels.filter(label => label === "Principal()").length, 1);
});

test("el paso elegido se conserva al aislar una función y al volver", () => {
    const events = [...opening, ...finishing];
    const all = play(events, "correct");
    for (const title of ["Avisar", "Fallar", "Principal"]) {
        const own = play(events, "correct", scope(title));
        for (const [index, node] of own.nodes.entries()) {
            const inAll = relocateDiagramPlaybackStep(own.steps, all.steps, index);
            assert.equal(all.nodes[inAll].id, node.id);
            assert.equal(relocateDiagramPlaybackStep(all.steps, own.steps, inAll), index, `${title}, paso ${index}`);
        }
        // Lo que ocurre fuera corresponde al último paso propio hasta entonces.
        let last = -1;
        for (const [index, node] of all.nodes.entries()) {
            if (own.nodes.some(({ id }) => id === node.id)) { last++; }
            assert.equal(relocateDiagramPlaybackStep(all.steps, own.steps, index), last, `${title}, fuera, paso ${index}`);
        }
    }
    assert.equal(relocateDiagramPlaybackStep(all.steps, all.steps, -1), -1);
    assert.equal(relocateDiagramPlaybackStep(all.steps, [], 3), -1);
});

test("sólo se marca el fallo en una función que quedó abierta", () => {
    const events = [...opening, ...unwinding];
    const failure = title => play(events, "error", scope(title));
    // Terminó bien antes de que otra fallara.
    assert.deepEqual([failure("Avisar").labels.at(-1), failure("Avisar").lastStepFailed], ["Fin", false]);
    assert.deepEqual([failure("Fallar").labels.at(-1), failure("Fallar").lastStepFailed], ["Salida A[9][1]", true]);
    // Su llamada no llegó a volver.
    assert.deepEqual([failure("Principal").labels.at(-1), failure("Principal").lastStepFailed], ["Fallar(A)", true]);
    assert.equal(play([], "error", scope("Avisar")).lastStepFailed, false);
});

test("retroceder recupera exactamente el estado de cada paso", () => {
    const { steps, nodes } = play([...opening, ...finishing], "correct");
    const state = index => {
        const { visited, visitedNodeIds, activeNode } = projectDiagramExecutionEdges(model, steps, nodes, index);
        return [visited.map(edge => edge.identity.modelId), visitedNodeIds, activeNode?.id];
    };
    const forward = steps.map((step, index) => state(index));
    for (let index = steps.length - 1; index >= 0; index--) { assert.deepEqual(state(index), forward[index]); }
});

// El modelo del panel es inmutable y conserva su secuencia entre lotes.
const received = () => restoreDiagramModel(JSON.parse(JSON.stringify(createDiagramModelPacket(model))));

test("una traza que crece por lotes da la misma secuencia que calcularla entera", () => {
    const pause = [{ type: "stopped", reason: "breakpoint", location: at(7), state: {} }, { type: "continued" }];
    const runs = [
        [[...opening, ...finishing], "correct"], [[...opening, ...unwinding], "error"], [[...opening, ...unwinding], "cancelled"],
        [[...opening.slice(0, 5), ...pause, ...opening.slice(5), ...finishing], "correct"],
        // Sin identificadores de marco, como en una traza antigua, y mezclados.
        [opening.map(event => event.flow ? { ...event, flow: { ...event.flow, frameId: undefined, parentFrameId: undefined } } : event), "correct"],
        [opening.map((event, i) => event.flow && i < 6 ? { ...event, flow: { ...event.flow, frameId: undefined, parentFrameId: undefined } } : event), "correct"]
    ];
    const compared = ({ steps, lastStepFailed, presentationState }) => JSON.parse(JSON.stringify([steps, lastStepFailed, presentationState]));
    for (const [events, status] of runs) {
        const service = new ExecutionTraceService();
        const { traceId } = service.start({ sourcePath: "p.clrs", debug: true });
        for (const event of events) { service.accept(traceId, event); }
        const { steps } = service.getSnapshot();
        for (const batch of [1, 3, 7]) {
            for (const view of [diagram => diagram, diagram => focusDiagram(diagram, diagram.subgraphs[2].id)]) {
                const growing = view(received());
                const delivered = [];
                for (let count = 0; count < steps.length + batch; count += batch) {
                    const trace = { traceId, status: "running", steps: steps.slice(0, count) };
                    const result = createDiagramPlaybackTrace(growing, trace);
                    assert.deepEqual(compared(result), compared(createDiagramPlaybackTrace(view(received()), trace)), `${count} de ${steps.length}`);
                    assert.notEqual(result.steps, delivered.at(-1)?.[0], "React distingue cada lote");
                    delivered.push([result.steps, JSON.stringify(result.steps)]);
                }
                const ended = { traceId, status, steps };
                assert.deepEqual(compared(createDiagramPlaybackTrace(growing, ended)), compared(createDiagramPlaybackTrace(view(received()), ended)), status);
                // Lo entregado antes no cambió por debajo.
                for (const [list, before] of delivered) { assert.equal(JSON.stringify(list), before); }
                // Otra ejecución, o la misma vuelta a recibir, empieza de cero.
                const again = { traceId: "otra", status: "running", steps: steps.slice(0, 4) };
                assert.deepEqual(compared(createDiagramPlaybackTrace(growing, again)), compared(createDiagramPlaybackTrace(view(received()), again)));
            }
        }
    }
});

test("cada lote sólo consulta sus propios pasos", () => {
    const diagram = received();
    const { steps } = (() => {
        const service = new ExecutionTraceService();
        const { traceId } = service.start({ sourcePath: "p.clrs" });
        for (const event of [...opening, ...finishing]) { service.accept(traceId, event); }
        return service.getSnapshot();
    })();
    const read = new Set();
    const watched = steps.map((step, i) => new Proxy(step, { get(target, key) { read.add(i); return target[key]; } }));
    const receive = count => {
        read.clear();
        createDiagramPlaybackTrace(diagram, { traceId: "t", status: "running", steps: watched.slice(0, count) });
        return [...read];
    };
    receive(12);
    assert.deepEqual(receive(15), [12, 13, 14]);
    assert.deepEqual(receive(15), []);
});

test("buscar por línea en un modelo inmutable equivale a recorrerlo", () => {
    const diagram = received();
    const lines = SOURCE.split("\n");
    for (let round = 0; round < 2; round++) {
        for (let startLine = 0; startLine <= lines.length + 1; startLine++) {
            for (const startColumn of [1, 5, 9, 14, 22]) {
                const location = { startLine, startColumn };
                assert.equal(findDiagramNodeAtLocation(diagram, location)?.id, findDiagramNodeAtLocation(model, location)?.id, JSON.stringify(location));
            }
        }
    }
    assert.equal(Object.isFrozen(diagram) && !Object.isFrozen(model), true);
    assert.ok(getDiagramNodes(diagram).length > 0);
});

// Doble del DOM con lo que usa la animación: árbol, geometría recta y Web Animations.
function flowElement(name, attributes = {}, animations = []) {
    const classes = new Set((attributes.class ?? "").split(" ").filter(Boolean));
    const attrs = new Map(Object.entries(attributes));
    const element = {
        name, children: [], parentNode: null, style: { setProperty() {} },
        classList: { contains: value => classes.has(value), add: (...values) => values.forEach(value => classes.add(value)),
            remove: (...values) => values.forEach(value => classes.delete(value)) },
        ownerDocument: { createElementNS: (_, tag) => flowElement(tag, {}, animations) },
        get attributes() { return [...attrs].map(([key, value]) => ({ name: key, value })); },
        get firstChild() { return element.children[0] ?? null; },
        get nextSibling() { return element.parentNode.children[element.parentNode.children.indexOf(element) + 1] ?? null; },
        getAttribute: key => attrs.get(key) ?? null, setAttribute: (key, value) => attrs.set(key, value),
        removeAttribute: key => attrs.delete(key), cloneNode: () => flowElement(name, Object.fromEntries(attrs), animations),
        appendChild: child => element.insertBefore(child, null),
        insertBefore(child, reference) {
            child.parentNode = element;
            element.children.splice(reference ? element.children.indexOf(reference) : element.children.length, 0, child);
            return child;
        },
        remove() { element.parentNode.children.splice(element.parentNode.children.indexOf(element), 1); },
        querySelector: () => element.children.find(child => child.name === "rect") ?? null,
        // Una flecha es una vertical; un contorno, un perímetro de 100 × 40.
        ends: () => attrs.get("d").match(/-?[\d.]+/gu).map(Number),
        getTotalLength() { return name === "rect" ? 280 : element.ends().at(-1) - element.ends()[1]; },
        getPointAtLength(at) {
            if (name !== "rect") { return { x: element.ends()[0], y: element.ends()[1] + at }; }
            return at <= 100 ? { x: at, y: 0 } : at <= 140 ? { x: 100, y: at - 100 }
                : at <= 240 ? { x: 240 - at, y: 40 } : { x: 0, y: 280 - at };
        },
        animate(frames, timing) {
            const animation = { element, frames, timing, cancelled: false };
            animation.finished = new Promise((resolve, reject) => {
                animation.finish = resolve;
                animation.cancel = () => { animation.cancelled = true; reject(new Error("cancelada")); };
            });
            animations.push(animation);
            return animation;
        }
    };
    return element;
}

/** Dos flechas seguidas, a través de una unión, hasta una figura en (0, 100). */
function flowFixture({ reducedMotion = false, visitedBefore = false } = {}) {
    const animations = [];
    const connections = flowElement("g", {}, animations);
    const edges = new Map([["E1", "M50 0L50 40"], ["E2", "M50 52L50 92.5"]].map(([id, d]) =>
        [id, connections.appendChild(flowElement("path", { d, class: "diagram-edge" }, animations))]));
    const target = flowElement("g", { class: "node node-process" }, animations);
    target.appendChild(flowElement("rect", {}, animations));
    target.appendChild(flowElement("text", { class: "label" }, animations));
    const keeps = [];
    const view = createDiagramView({ nodes: new Map([["N", target]]), edges, keep: (...call) => keeps.push(call),
        getNodeBox: () => ({ x: 0, y: 100, width: 100, height: 40 }),
        svgElement: { querySelectorAll: () => [], ownerDocument: { defaultView: { matchMedia: () => ({ matches: reducedMotion }) } } } });
    const states = presentDiagramStates(view);
    states.updateNodes({ execution: null }, new Map([["N", { execution: { phase: "active", visited: visitedBefore, live: false } }]]));
    states.updateEdges({ visited: false, shared: false }, new Map([...edges.keys()].map(id => [id, { visited: true, shared: false }])));
    const steps = [...edges.keys()].map(modelId => ({ identity: { modelId } }));
    return {
        animations, connections, edges, target, steps, keeps, player: createDiagramPlaybackAnimation(view),
        of: name => animations.filter(({ element }) => element.getAttribute("class") === "clrs-diagram-playback-" + name),
        lit: () => [...edges.values()].map(edge => edge.classList.contains("clrs-diagram-execution-visited") && !edge.getAttribute("data-clrs-unlit")),
        contour: () => target.getAttribute("data-clrs-contour"),
        clean: () => connections.children.length === 2 && target.children.length === 2
    };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test("flujo: el cometa recorre las flechas, las enciende y después ilumina la figura", async () => {
    const flow = flowFixture();
    const completion = flow.player.play(flow.steps, "N", 800);
    // Todo dura lo pactado: el viaje y, desde su final, la llegada.
    const ends = flow.animations.map(({ timing }) => (timing.delay ?? 0) + timing.duration);
    assert.equal(Math.max(...ends), 800);
    const travel = 800 * (1 - DIAGRAM_PLAYBACK_ARRIVAL);
    assert.equal(flow.of("trace")[0].timing.duration, travel);
    for (const name of ["flash", "wrap", "spark"]) { assert.equal(flow.of(name)[0].timing.delay, travel, name); }
    assert.ok(flow.of("wave")[0].timing.delay > travel);

    // Un solo recorrido, sin saltos en la unión, hasta el contorno de la figura.
    const [trace] = flow.of("trace");
    assert.equal(trace.element.getAttribute("d"), "M50 0L50 40 L50 52L50 92.5 L50 100");
    const layers = ["halo", "tail", "body", "core"].map(name => flow.of(name)[0]);
    assert.ok(layers.every(({ element }) => element.parentNode === trace.element.parentNode));
    assert.equal(trace.element.parentNode.getAttribute("data-clrs-transient"), "true");
    // La luz rodea la figura desde el punto de contacto: el centro del lado superior.
    const [wrap] = flow.of("wrap");
    assert.ok(Math.abs(Number(wrap.frames[0].strokeDashoffset) + 50) < 3);
    assert.equal(wrap.element.parentNode, flow.target.children[2], "Encima del contorno y debajo del texto");

    // Hasta que llega, cada pieza se ve como antes, aunque ya conste como recorrida.
    assert.ok([...flow.edges.values()].every(edge => edge.classList.contains("clrs-diagram-execution-visited")));
    assert.ok(flow.target.classList.contains("clrs-diagram-execution-active"));
    assert.deepEqual([flow.lit(), flow.contour()], [[false, false], null]);
    const marks = flow.animations.filter(({ frames }) => frames.length === 0);
    assert.ok(marks[0].timing.duration < marks[1].timing.duration && marks[1].timing.duration <= travel);
    marks[0].finish();
    await settle();
    assert.deepEqual([flow.lit(), flow.contour()], [[true, false], null]);
    marks[1].finish();
    wrap.finish();
    await settle();
    assert.deepEqual([flow.lit(), flow.contour()], [[true, true], "execution-active"]);
    flow.animations.forEach(animation => animation.finish());
    await completion;
    assert.ok(flow.clean());
});

test("flujo: una flecha y una figura ya recorridas siguen encendidas", () => {
    const flow = flowFixture({ visitedBefore: true });
    void flow.player.play(flow.steps, "N", 480, { known: [flow.steps[0]] });
    assert.deepEqual([flow.lit(), flow.contour()], [[true, false], "execution-visited"]);
});

test("flujo: cancelar o avanzar deprisa deja el estado nuevo sin restos", async () => {
    const flow = flowFixture();
    const first = flow.player.play(flow.steps, "N");
    const started = flow.animations.length;
    // Un salto entre ámbitos no inventa una flecha, pero la figura se ilumina igual.
    const second = flow.player.play([], "N");
    assert.ok(flow.animations.slice(0, started).every(animation => animation.cancelled));
    assert.equal(flow.connections.children.length, 2);
    assert.equal(flow.animations.length - started, 4);
    assert.equal(Math.max(...flow.animations.slice(started).map(({ timing }) => timing.delay + timing.duration)), 480 * DIAGRAM_PLAYBACK_ARRIVAL);
    await first;
    // Terminar el primero no suelta lo que retiene el segundo.
    assert.deepEqual([flow.lit(), flow.contour()], [[true, true], null]);
    flow.player.cancel();
    assert.deepEqual([flow.clean(), flow.contour()], [true, "execution-active"]);
    assert.deepEqual(flow.keeps.at(-1), ["playback", []]);
    await second;
});

test("flujo: con movimiento reducido o sin geometría no hay animación ni espera", async () => {
    const reduced = flowFixture({ reducedMotion: true });
    await reduced.player.play(reduced.steps, "N");
    const missing = flowFixture();
    await missing.player.play([{ identity: { modelId: "ausente" } }], "N");
    for (const flow of [reduced, missing]) {
        assert.deepEqual([flow.animations.length, flow.lit(), flow.contour()], [0, [true, true], "execution-active"]);
    }
});

test("flujo: cada velocidad termina antes del paso siguiente", () => {
    assert.deepEqual([900, 500, 250].map(getDiagramPlaybackDuration), [800, 480, 240]);
    assert.equal(getDiagramPlaybackDuration("otra"), 480);
});
