// Ensayo optativo: reproducción de trazas reales en el panel compilado. Lo que se ve en cada paso debe ser lo que dice la secuencia, y
// recorrerla nunca debe volver a dibujar el diagrama.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { describeExecutionStep } from "../../frontend/src/execution/ExecutionTraceState.js";
import { focusDiagram } from "../../frontend/src/navigation/DiagramNavigation.js";
import { readDiagram } from "../../test/support/DiagramReading.js";
import {
    createDiagramPlaybackTrace, findDiagramExecutionNode, isEditableDiagramEntity, projectDiagramExecutionEdges
} from "../../src/api/shared/visualization.js";
import { ProgramCompilationService } from "../../src/compiler/services/ProgramCompilationService.js";
import { ExecutionTraceService } from "../../src/runtime/ExecutionTraceService.js";
import { reportPanels, runPanels } from "./panel-session.mjs";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string" }, verbose: { type: "boolean" }
} });

const SOURCE = `Factorial(n)
    si n <= 1
        retornar 1
    retornar n * Factorial(n - 1)

Avisar(n)
    escribir n

Mostrar(A, n)
    escribir A[n][1]

Principal()
    total = 0
    fila = 0
    para i = 1 hasta 2
        si i > 1
            total = Factorial(i)
        sino
            Avisar(i)
    mientras total > 1
        total = total - 1
    A = [[1], [2]]
    leer fila
    Mostrar(A, fila)
    escribir "Listo"
`;
const model = readDiagram(SOURCE);
const STATUS = { running: "Ejecutando", correct: "Correcto", error: "Error", cancelled: "Interrumpido" };
const FORWARD = ["Paso siguiente", "Último paso"], BACKWARD = ["Primer paso", "Paso anterior"];

/** Eventos de una ejecución real del programa con esa entrada. */
async function execute(input) {
    const temp = await realpath(os.tmpdir());
    const folder = await mkdtemp(path.join(temp, "clrs-playback-"));
    try {
        const artifact = await new ProgramCompilationService().compileSource(SOURCE, path.join(folder, "programa.clrs"));
        const program = path.join(folder, "programa.mjs"), trace = path.join(folder, "traza.jsonl");
        await writeFile(program, artifact.generatedCode);
        await new Promise(resolve => {
            execFile(process.execPath, [program], { env: { ...process.env, CLRS_TRACE_FILE: trace }, timeout: 30_000 }, resolve).stdin.end(input);
        });
        return (await readFile(trace, "utf8")).split("\n").filter(Boolean).map(line => JSON.parse(line)).filter(({ type }) => type !== "coverage");
    } finally {
        if (path.dirname(folder) === temp) { await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); }
    }
}
const [correct, failed] = await Promise.all([execute("1\n"), execute("9\n")]);
assert.equal(correct.at(-1).status, "correct");
assert.equal(failed.at(-1).status, "error");

/** Lo que debe verse en cada paso, calculado sin el panel. */
function expect(events, diagram = model, { status } = {}) {
    const service = new ExecutionTraceService();
    const { traceId } = service.start({ sourcePath: "programa.clrs" });
    for (const event of events) { service.accept(traceId, event); }
    const trace = service.getSnapshot();
    const playback = createDiagramPlaybackTrace(diagram, { ...trace, status: status ?? trace.status });
    const nodes = playback.steps.map(step => findDiagramExecutionNode(diagram, step));
    const identify = node => isEditableDiagramEntity(node) ? node.identity.id : "sin identidad";
    const identity = new Map(nodes.filter(Boolean).map(node => [node.id, identify(node)]));
    return playback.steps.map((step, index) => {
        const live = index === playback.steps.length - 1 ? playback.presentationState : null;
        const { activeNode, visited, visitedNodeIds, activePath } = projectDiagramExecutionEdges(diagram, playback.steps, nodes, index, live);
        const last = index === playback.steps.length - 1;
        return {
            path: activePath.length, target: activeNode && identify(activeNode), label: activeNode?.label,
            view: {
                status: STATUS[playback.status], counter: `Paso ${index + 1}/${playback.steps.length}`,
                description: describeExecutionStep(live ?? step, nodes[index]),
                active: activeNode ? [identify(activeNode)] : [], visited: visitedNodeIds.map(id => identity.get(id)).sort(),
                error: last && activeNode && playback.lastStepFailed ? [identify(activeNode)] : [],
                waiting: activeNode && ["wait", "paused"].includes(live?.flow.kind) ? [identify(activeNode)] : [],
                edges: visited.length, enabled: [...index > 0 ? BACKWARD : [], ...last ? [] : FORWARD]
            }
        };
    });
}

const SHARDS = 2;

async function exercise(panel, shard) {
    const { driver, state, until, trace, session } = panel;
    const results = new Map();
    const problems = [];
    let current = null, position = 0;
    const press = label => state(`panel.press(${JSON.stringify(label)})`);
    const choose = (label, value) => state(`panel.choose(${JSON.stringify(label)}, ${JSON.stringify(value)})`);
    const speed = value => choose("Velocidad de reproducción", String(value));
    const view = async () => { const { pulses, playing, ...rest } = await state("panel.playback()"); return rest; };
    const start = () => { current = trace.start({ sourcePath: "programa.clrs", documentVersion: session.version }).traceId; };
    const feed = events => { for (const event of events) { trace.accept(current, event); } };
    // El Host agrupa los pasos cada 40 ms.
    async function shows(expected, message = "") {
        let seen;
        await until(async () => { seen = await view(); return JSON.stringify(seen) === JSON.stringify(expected); }, "", 2500).catch(() => {});
        assert.deepEqual(seen, expected, message);
    }
    async function load(events) {
        start();
        feed(events);
        await shows(expect(events).at(-1).view, "Traza recién terminada");
    }
    async function goTo(index, steps) {
        await press("Primer paso");
        for (let i = 0; i < index; i++) { await press("Paso siguiente"); }
        assert.deepEqual(await view(), steps[index].view);
    }
    // La vista confirma que recibió el programa: con el equipo ocupado, después de dibujarlo.
    await until(() => panel.requests.includes("document-ready"), "La vista no confirmó el programa.");
    async function check(name, action, { draws = 0, requests = [] } = {}) {
        if (values.only ? !name.includes(values.only) || shard > 0 : position++ % SHARDS !== shard) { return; }
        try {
            await speed(500);
            if (await state(`panel.document.querySelector('[aria-label="Flujo visible"]').value`) !== "__all__") {
                await state("panel.expectRender()");
                await choose("Flujo visible", "__all__");
                await panel.rendered();
            }
            await state("panel.countDrawings()");
            await panel.pump();
            panel.requests.length = 0;
            results.set(name, await action() ?? true);
            assert.equal(await state("panel.drawings"), draws, "Dibujos nuevos");
            // Mirar una ejecución no debe tocar el programa ni el depurador.
            await panel.pump();
            assert.deepEqual(panel.requests, requests, "Solicitudes al Host");
        } catch (error) {
            results.delete(name);
            problems.push(`${name}: ${error.message}`);
        }
    }
    async function centered() {
        const [area, box] = [await state("panel.free()"), await state("panel.activeFigure()")];
        for (const [low, high] of [["left", "right"], ["top", "bottom"]]) {
            const gap = (box[low] + box[high] - area[low] - area[high]) / 2;
            assert.ok(Math.abs(gap) <= 2, `Paso activo a ${gap.toFixed(1)} px del centro`);
        }
    }

    const steps = expect(correct);
    for (const [name, events] of [["terminada", correct], ["con error", failed]]) {
        await check(`una traza ${name} se recorre hacia delante y hacia atrás`, async () => {
            const all = expect(events), seen = [];
            await load(events);
            await press("Primer paso");
            for (const [index, step] of all.entries()) {
                if (index > 0) { await press("Paso siguiente"); }
                assert.deepEqual(await view(), step.view, "Avance, paso " + (index + 1));
                if (index % 5 === 0) { await centered(); }
                seen.push(step.label);
            }
            for (const step of all.slice(0, -1).reverse()) {
                await press("Paso anterior");
                assert.deepEqual(await view(), step.view, "Retroceso");
            }
            await press("Último paso");
            assert.deepEqual(await view(), all.at(-1).view, "Último");
            return seen;
        });
    }
    await check("un fallo conserva la historia ya mostrada", async () => {
        start();
        feed(failed.slice(0, -1));
        const live = expect(failed.slice(0, -1), model, { status: "running" });
        await shows(live.at(-1).view);
        const at = live.findIndex(({ label }) => label === "Fin");
        assert.ok(at > 0, "Una función ya terminó");
        await goTo(at, live);
        feed(failed.slice(-1));
        await until(async () => (await view()).status === "Error", "No se informó el fallo.");
        const { status, counter, enabled, ...rest } = await view();
        const { status: _status, counter: before, enabled: _enabled, ...expected } = live[at].view;
        assert.deepEqual({ counter: counter.split("/")[0], ...rest }, { counter: before.split("/")[0], ...expected });
        // El error deshace los marcos abiertos: ningún Fin debe asomar.
        start();
        await until(async () => (await view()).counter === "Paso 0/0" || (await view()).status === "Ejecutando", "No empezó.");
        await state("panel.watchCounter()");
        feed(failed);
        await shows(expect(failed).at(-1).view);
        const total = expect(failed).length;
        for (const [, text] of await state("panel.ticks")) { assert.ok(Number(text.split("/")[1]) <= total, "Paso ficticio: " + text); }
    });
    for (const [option, total] of [[5000, 4200], [900, 800], [500, 480], [250, 240]]) {
        await check(`el flujo dura ${total} ms`, async () => {
            await load(correct);
            await speed(option);
            const measured = [];
            for (const wanted of [1, 2, 3]) {
                const index = steps.findIndex((step, i) => i > 0 && step.path === wanted);
                if (index < 0) { continue; }
                await goTo(index - 1, steps);
                await delay(total + 80);
                const { pulses, arrivals, pulsed, planned, ended, left } = await state("panel.measurePulse()");
                assert.deepEqual({ pulses, arrivals, left }, { pulses: 1, arrivals: [steps[index].target], left: 0 });
                assert.deepEqual([Math.round(planned), Math.round(planned - pulsed)], [total, total * 0.4], "Duración y llegada");
                assert.ok(Math.abs(ended - total) <= 120, `Se vio ${ended.toFixed(0)} ms`);
                measured.push(wanted);
            }
            assert.ok(measured.length > 1);
            return measured;
        });
    }
    await check("retroceder o avanzar deprisa no deja pulsos", async () => {
        await load(correct);
        await speed(900);
        await goTo(3, steps);
        for (let i = 0; i < 4; i++) { await press("Paso siguiente"); }
        assert.ok((await state("panel.playback()")).pulses <= 1, "Cometas de pasos anteriores");
        await press("Paso anterior");
        assert.equal((await state("panel.playback()")).pulses, 0);
        assert.deepEqual(await view(), steps[6].view);
    });
    for (const [option, label] of [[250, "2×"], [500, "1×"]]) {
        await check(`la reproducción automática sigue la cadencia de ${label}`, async () => {
            await load(correct);
            await speed(option);
            await press("Primer paso");
            await state("panel.watchCounter()");
            await press("Reproducir ejecución");
            const wanted = option === 250 ? steps.length : 7;
            await until(() => state(`panel.ticks.length >= ${wanted - 1}`), "No avanzó.", wanted * option + 3000);
            if (wanted < steps.length) { await press("Pausar ejecución"); }
            const ticks = await state("panel.ticks");
            assert.deepEqual(ticks.slice(0, wanted - 1).map(([, text]) => text), steps.slice(1, wanted).map(step => step.view.counter));
            const average = (ticks[wanted - 2][0] - ticks[0][0]) / (wanted - 2);
            assert.ok(Math.abs(average - option) <= option * 0.15, `Cadencia media de ${average.toFixed(0)} ms`);
            await until(async () => !(await state("panel.playback()")).playing, "Sigue reproduciendo.");
            await shows(steps[ticks.length].view);
        });
    }
    await check("reproducir mientras llegan pasos avanza a su cadencia", async () => {
        start();
        feed(correct.slice(0, 6));
        await until(async () => (await view()).counter !== "Paso 0/0", "No llegó la traza.");
        await press("Primer paso");
        await speed(500);
        await state("panel.watchCounter()");
        await press("Reproducir ejecución");
        // Un paso cada 100 ms: el doble de rápido que la reproducción.
        const end = Date.now() + 3200;
        for (const event of correct.slice(6, -1)) {
            if (Date.now() > end) { break; }
            feed([event]);
            const next = Date.now() + 100;
            await until(() => Date.now() >= next, "");
        }
        await until(() => Date.now() >= end, "", 4000);
        const { counter } = await view();
        assert.ok(Number(/\d+/u.exec(counter)[0]) >= 6, `Tras 3,2 s sólo llegó a «${counter}»`);
        await press("Pausar ejecución");
    });
    await check("la ejecución en vivo se sigue y se centra", async () => {
        start();
        for (let i = 0; i < correct.length - 1; i += 6) {
            const prefix = correct.slice(0, Math.min(i + 6, correct.length - 1));
            feed(correct.slice(i, i + 6).filter(({ type }) => type !== "end"));
            const last = expect(prefix, model, { status: "running" }).at(-1);
            if (last) { await shows(last.view); await state("panel.settle()"); await centered(); }
        }
        feed(correct.slice(-1));
        await shows(steps.at(-1).view);
        assert.equal((await state("panel.playback()")).pulses, 0, "En vivo no hay pulsos");
    });
    await check("cambiar de alcance conserva el paso", async () => {
        await load(correct);
        const scope = model.subgraphs.find(({ title }) => title === "Principal").id;
        const own = expect(correct, focusDiagram(model, scope));
        const label = "Mostrar(A, fila)";
        const [inAll, inScope] = [steps, own].map(list => list.findIndex(step => step.label === label));
        await goTo(inAll, steps);
        await state("panel.expectRender()");
        await choose("Flujo visible", scope);
        await panel.rendered();
        await shows(own[inScope].view, "Al aislar");
        await state("panel.expectRender()");
        await choose("Flujo visible", "__all__");
        await panel.rendered();
        await shows(steps[inAll].view, "Al volver");
    }, { draws: 2 });
    await check("se puede aislar una función con la ejecución terminada", async () => {
        const scope = model.subgraphs.find(({ title }) => title === "Avisar").id;
        const isolated = focusDiagram(model, scope);
        for (const events of [correct, failed]) {
            await load(events);
            await state("panel.expectRender()");
            await choose("Flujo visible", scope);
            await panel.rendered();
            const last = expect(events, isolated).at(-1).view;
            // Terminó bien aunque después fallara otra.
            assert.deepEqual(last.error, []);
            await shows(last, "Aislada");
            await state("panel.expectRender()");
            await choose("Flujo visible", "__all__");
            await panel.rendered();
        }
    }, { draws: 4 });
    await check("terminar una función aislada muestra a dónde vuelve", async () => {
        await load(correct);
        const scope = model.subgraphs.find(({ title }) => title === "Avisar").id;
        await press("Primer paso");
        await state("panel.expectRender()");
        await choose("Flujo visible", scope);
        await panel.rendered();
        const own = expect(correct, focusDiagram(model, scope));
        // En Inicio todavía no se ha entrado en ella.
        assert.equal((await view()).counter, "Paso 0/3");
        await press("Paso siguiente");
        await shows(own[0].view);
        await press("Paso siguiente");
        await shows(own[1].view);
        await state("panel.expectRender()");
        await press("Paso siguiente");
        await panel.rendered();
        await shows(steps[steps.findIndex(({ label }) => label === "Fin")].view);
        assert.equal(await state(`panel.document.querySelector('[aria-label="Flujo visible"]').value`), "__all__");
    }, { draws: 2 });
    await check("redibujar a mitad de un pulso conserva el paso", async () => {
        await load(correct);
        await speed(900);
        const index = steps.findIndex((step, i) => i > 3 && step.path > 0);
        await goTo(index, steps);
        for (const style of ["orthogonal", "curved"]) {
            await state("panel.expectRender()");
            await choose("Estilo de conexiones", style);
            await panel.rendered();
            await shows(steps[index].view);
            assert.equal((await state("panel.playback()")).pulses, 0);
        }
    }, { draws: 2 });
    await check("sin animaciones se ve lo mismo", async () => {
        await driver.reduceMotion(true);
        try {
            await load(correct);
            const index = steps.findIndex((step, i) => i > 3 && step.path > 0);
            await goTo(index - 1, steps);
            const { pulses, arrivals } = await state("panel.measurePulse()");
            assert.deepEqual([pulses, arrivals], [0, []]);
            assert.deepEqual(await view(), steps[index].view);
        } finally { await driver.reduceMotion(false); }
    });
    await check("esperas y pausas no cuentan como pasos", async () => {
        const at = correct.findIndex(({ type, location }) => type === "location" && location.startLine === 24);
        const { location } = correct[at];
        const flow = (kind, extra = {}) => ({ type: "gui-flow", location, flow: { kind, contextId: 1, frameId: 1, ...extra } });
        const statement = { type: "location", location, flow: { kind: "statement", contextId: 1, frameId: 1 } };
        const history = [...correct.slice(0, at), statement];
        const count = expect(history, model, { status: "running" }).length;
        start();
        feed(history);
        const seen = [];
        for (const [name, events] of [["espera", [flow("wait", { reason: "dialog", functionName: "Mensaje" })]], ["reanuda", [flow("resume", { functionName: "Mensaje" })]],
            ["continúa en su sentencia", [{ ...statement }]],
            ["pausa", [{ type: "stopped", reason: "breakpoint", location, state: {} }]], ["continúa", [{ type: "continued" }]],
            ["pausa en una espera", [flow("wait", { reason: "dialog" }), { type: "stopped", reason: "breakpoint", location, state: {} }]],
            ["sigue esperando", [{ type: "continued" }]]]) {
            history.push(...events);
            feed(events);
            const last = expect(history, model, { status: "running" }).at(-1);
            await shows(last.view, name);
            const total = count + (seen.length >= 2 ? 1 : 0);
            assert.equal(last.view.counter, `Paso ${total}/${total}`, name);
            seen.push([name, last.view.description, last.view.waiting.length]);
        }
        return seen;
    });
    await check("ejecutar y detener el programa no es reproducir su historial", async () => {
        const run = label => state(`panel.document.querySelector('[aria-label="${label}"]').click()`);
        start();
        feed(correct.slice(0, 9));
        await shows(expect(correct.slice(0, 9), model, { status: "running" }).at(-1).view);
        await run("Detener ejecución de código CLRS");
        trace.requestCancellation(current);
        trace.cancel(current);
        const cancelled = expect(correct.slice(0, 9), model, { status: "cancelled" });
        await shows(cancelled.at(-1).view, "La historia interrumpida se puede revisar");
        await goTo(2, cancelled);
        await run("Ejecutar código CLRS");
        await shows(cancelled[2].view);
    }, { requests: ["stop-document", "execute-document"] });
    await check("editar el código retira la traza", async () => {
        await load(correct);
        await panel.write(SOURCE.replace("Listo", "Terminado"), { fit: false });
        const empty = await view();
        assert.deepEqual([empty.counter, empty.status, empty.active, empty.visited, empty.edges, empty.enabled], ["Paso 0/0", "Sin ejecución", [], [], 0, []]);
        await panel.write(SOURCE, { fit: false });
    }, { draws: 2 });
    return { results, problems };
}

const outcome = await runPanels({ browser, shards: SHARDS, source: SOURCE, exercise, size: [1200, 900] });
process.exitCode = reportPanels(outcome) ? 1 : 0;
