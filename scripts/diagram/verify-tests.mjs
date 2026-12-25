// Ensayo optativo: la lista de pruebas de la barra en el panel compilado. Los
// resultados y los pasos son de pruebas ejecutadas de verdad.
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { describeExecutionStep } from "../../frontend/src/execution/ExecutionTraceState.js";
import { DiagramService } from "../../frontend/src/services/DiagramService.js";
import { readTestSteps, TestExecutor, TestSessionProcess } from "../../src/api/host/testing.js";
import {
    createDiagramPlaybackTrace, findDiagramExecutionNode, getDiagramNodes, projectDiagramExecutionEdges
} from "../../src/api/shared/visualization.js";
import { CompilationService } from "../../src/compiler/services/CompilationService.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";
import { reportPanels, runPanels } from "./panel-session.mjs";

const { positionals: [browser], values } = parseArgs({ allowPositionals: true, options: {
    only: { type: "string" }, verbose: { type: "boolean" }
} });

const MAIN = "C:/p/orden.prueba.clrs";
const FILES = { "C:/p/cuenta.clrs": "Doble(n)\n    r = n * 2\n    retornar r\n" };
const SOURCE = `incluir "clrs.lib.std"
incluir "clrs.lib.tst"
incluir "./cuenta.clrs"

CasosDoble()
    retornar [["dos", 2, 4], ["tres", 3, 7], ["cinco", 5, 10]]

ProbarDoble(caso, n, esperado)
    x = Doble(n)
    si x > 6
        escribir caso
    AfirmarIgual(esperado, x)

ProbarOmitida()
    OmitirPrueba("falta decidir")

ProbarSuma()
    total = 0
    para i = 1 hasta 3
        total = total + i
    AfirmarIgual(6, total)
`;
const PASSING = SOURCE.replace("3, 7", "3, 6");
const model = new DiagramService().buildFromSource(SOURCE).value.diagram;
const identify = label => {
    const node = getDiagramNodes(model).find(item => item.label === label);
    assert.ok(node, "Falta " + label);
    return node.identity.id;
};

/** Ejecuta las pruebas de ese texto y entrega cada resultado como lo hace ▶. */
async function execute(source, { selection = null } = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(FILES) });
    const { ast, linked, sources, semanticModel } = service.prepareSource(source, MAIN);
    const { results } = await new TestExecutor({ generator: service.generator, sessionProcess: new TestSessionProcess() }).execute({
        selection, recordsSteps: true,
        program: { ast, sources, semanticModel, sourceCode: source, sourcePath: MAIN, rootAST: linked.root.frontend.ast }
    });
    return JSON.parse(JSON.stringify(results));
}
const [failing, passing] = await Promise.all([execute(SOURCE), execute(PASSING)]);
assert.deepEqual(failing.map(({ status }) => status), ["passed", "failed", "passed", "skipped", "passed"]);
assert.ok(passing.every(({ status }) => status !== "failed"));

/** Lo que debe verse en cada paso de una prueba, calculado sin el panel. */
function expect({ steps, status }) {
    const localized = readTestSteps(steps).map(step => step.location?.sourceIndex == null ? step : { ...step, location: null });
    const playback = createDiagramPlaybackTrace(model, {
        traceId: "prueba", isTest: true, status: { passed: "correct", skipped: "cancelled" }[status] ?? "error", steps: localized
    });
    const nodes = playback.steps.map(step => findDiagramExecutionNode(model, step));
    return playback.steps.map((step, index) => {
        const { activeNode, visitedNodeIds } = projectDiagramExecutionEdges(model, playback.steps, nodes, index);
        const identity = new Map(getDiagramNodes(model).map(node => [node.id, node.identity.id]));
        return {
            counter: `Paso ${index + 1}/${playback.steps.length}`, description: describeExecutionStep(step, nodes[index]),
            active: [activeNode.identity.id], visited: visitedNodeIds.map(id => identity.get(id)).sort()
        };
    });
}

const LISTS = {
    unrun: ["○ Doble Sin ejecutar", "○ Omitida Sin ejecutar", "○ Suma Sin ejecutar"],
    failing: ["✓ Doble · dos Pasó", "✕ Doble · tres Falló", "✓ Doble · cinco Pasó", "○ Omitida Omitida", "✓ Suma Pasó"]
};

const SHARDS = 3;

async function exercise(panel, shard) {
    const { driver, state, until, trace, session } = panel;
    const results = new Map();
    const problems = [];
    let position = 0;
    const settle = () => state("panel.settle()");
    /** La barra: qué prueba se ve, cuáles hay y qué dice. */
    const bar = () => state(`(() => {
        const read = selector => panel.document.querySelector(selector)?.textContent.trim() ?? null;
        const list = panel.document.querySelector(".execution-test-select");
        return {
            status: read(".execution-status"), counter: read(".execution-counter"), description: read(".execution-flow-description"),
            chosen: list?.querySelector("button").textContent.trim() ?? null,
            tests: list && [...list.options].map(option => option.textContent.trim()),
            runs: panel.document.querySelector(".execution-run-code-button").getAttribute("aria-label").startsWith("Ejecutar")
        };
    })()`);
    async function shows(expected, message) {
        let seen;
        try {
            await until(async () => {
                seen = await bar();
                return Object.entries(expected).every(([name, value]) => JSON.stringify(seen[name]) === JSON.stringify(value));
            }, "distinto", 5000);
        } catch { assert.deepEqual(Object.fromEntries(Object.keys(expected).map(name => [name, seen[name]])), expected, message); }
    }
    const start = () => trace.start({ sourcePath: MAIN, documentVersion: session.version }).traceId;
    const finish = (traceId, status) => trace.accept(traceId, { type: "end", status });
    async function run(outcomes, status = "error") {
        const traceId = start();
        for (const result of outcomes) { trace.accept(traceId, { type: "test", result }); }
        finish(traceId, status);
        await until(async () => (await bar()).runs && !(await bar()).tests.some(test => test.endsWith("Sin ejecutar")), "No llegaron los resultados.");
    }
    /** Elige en la lista abierta, como una persona. */
    async function pick(label) {
        await driver.click(await state('panel.center(".execution-test-select")'));
        const place = `(() => {
            const list = panel.document.querySelector(".execution-test-select");
            const option = [...list.options].find(item => item.textContent.includes(${JSON.stringify(label)}));
            return list.matches(":open") && option.getAnimations({ subtree: true }).length === 0 && option.getBoundingClientRect().width > 0
                ? panel.middle(option) : null;
        })()`;
        await until(async () => await state(place) !== null, "La lista no se abrió.");
        await driver.click(await state(place));
        await until(() => state('!panel.document.querySelector(".execution-test-select").matches(":open")'), "La lista no se cerró.");
    }
    /** Todas las figuras de una función, dentro de lo que no tapan las barras. */
    async function isWhole(name) {
        const ids = getDiagramNodes(model.subgraphs.find(({ title }) => title === name)).map(node => node.identity.id)
            .filter(id => id != null);
        const [area, minimap, boxes] = [await state("panel.free()"), await state('panel.rect(panel.document.querySelector(".diagram-minimap"))'), []];
        for (const id of ids) { boxes.push(await state(`panel.figure(${JSON.stringify(id)})`)); }
        return boxes.filter(Boolean).every(box => box.top >= area.top && box.bottom <= area.bottom && box.left >= area.left && box.right <= area.right &&
            (box.right <= minimap.left || box.left >= minimap.right || box.bottom <= minimap.top || box.top >= minimap.bottom));
    }
    async function check(name, action, { draws = 0, source = SOURCE } = {}) {
        if (values.only ? shard > 0 || !name.includes(values.only) : position++ % SHARDS !== shard) { return; }
        try {
            if (session.getSource() !== source) { await panel.write(source); }
            // Otra versión del mismo texto: ningún resultado anterior vale.
            else { await panel.write(source + "\n"); await panel.write(source); }
            await driver.click(await state(`panel.center('[aria-label="Ajustar diagrama completo"]')`));
            await settle();
            await shows({ tests: LISTS.unrun, counter: "Paso 0/0", runs: true }, "Punto de partida");
            await state("panel.countDrawings()");
            results.set(name, await action() ?? true);
            assert.equal(await state("panel.drawings"), draws, "Dibujos nuevos");
        } catch (error) {
            results.delete(name);
            problems.push(`${name}: ${error.message}`);
        }
    }

    await check("la lista aparece sola, y elegir una prueba sin ejecutar lleva a su función", async () => {
        await shows({ status: "Sin ejecución", chosen: "○ Doble", description: null });
        // Un acercamiento deja las otras funciones fuera de la vista.
        for (let i = 0; i < 6; i++) { await driver.wheel(await state(`panel.point(${JSON.stringify(identify("CasosDoble()"))})`), -240); }
        await settle();
        assert.equal(await isWhole("ProbarSuma"), false);
        await pick("Suma");
        await shows({ chosen: "○ Suma", counter: "Paso 0/0" });
        await until(() => isWhole("ProbarSuma"), "No se ve la función elegida.");
    });
    await check("al ejecutar se marca cada una y se abre la primera que falla, en su figura", async () => {
        await pick("Doble");
        const traceId = start();
        await shows({ status: "Ejecutando", runs: false, tests: LISTS.unrun, counter: "Paso 0/0" });
        trace.accept(traceId, { type: "test", result: failing[0] });
        await shows({ status: "Ejecutando", chosen: "✓ Doble · dos", tests: ["✓ Doble · dos Pasó", ...LISTS.unrun.slice(1)] });
        for (const result of failing.slice(1)) { trace.accept(traceId, { type: "test", result }); }
        finish(traceId, "error");
        await shows({
            status: "Falló", runs: true, chosen: "✕ Doble · tres", tests: LISTS.failing, description: "Se esperaba 7 y se obtuvo 6."
        });
        const { error, active, visited } = await state("panel.playback()");
        const last = expect(failing[1]).at(-1);
        assert.deepEqual([error, active, visited], [last.active, last.active, last.visited]);
        assert.deepEqual(error, [identify("AfirmarIgual(esperado, x)")]);
        await until(() => isWhole("ProbarDoble"), "La función que falló no se ve entera.");
    });
    await check("los pasos son los de esa prueba, de principio a fin", async () => {
        await run(failing);
        for (const [label, result] of [["Doble · cinco", failing[2]], ["Omitida", failing[3]], ["Suma", failing[4]], ["Doble · dos", failing[0]]]) {
            const steps = expect(result);
            await pick(label);
            await shows({ counter: steps.at(-1).counter });
            await state('panel.press("Primer paso")');
            for (const [index, expected] of steps.entries()) {
                const { counter, description, active, visited } = await state("panel.playback()");
                // El último paso de una omitida dice por qué se omitió.
                const text = result.status === "skipped" && index === steps.length - 1 ? "Omitida: falta decidir" : expected.description;
                assert.deepEqual({ counter, description, active, visited }, { ...expected, description: text }, `${label}, paso ${index + 1}`);
                if (index < steps.length - 1) { await state('panel.press("Paso siguiente")'); }
            }
        }
    });
    await check("la lista se usa con el teclado", async () => {
        await run(failing);
        await shows({ chosen: "✕ Doble · tres" });
        await state('panel.document.querySelector(".execution-test-select").focus()');
        await driver.press(" ");
        await until(() => state('panel.document.querySelector(".execution-test-select").matches(":open")'), "No se abrió con el teclado.");
        await driver.press("ArrowDown");
        await driver.press("Enter");
        await shows({ chosen: "✓ Doble · cinco", status: "Pasó" });
        assert.equal(await state('panel.document.activeElement.classList.contains("execution-test-select")'), true, "Se perdió el foco");
    });
    await check("la que se elige se conserva hasta la siguiente ejecución", async () => {
        await run(failing);
        await pick("Suma");
        await shows({ chosen: "✓ Suma", status: "Pasó" });
        // El panel vuelve a pedir su estado al abrirse otra vez.
        await panel.reopen();
        await shows({ chosen: "✓ Suma", tests: LISTS.failing });
        await run(failing);
        await shows({ chosen: "✕ Doble · tres" });
        await state("panel.countDrawings()");
    });
    await check("al corregir el programa se sigue viendo la misma prueba, que ahora pasa", async () => {
        await run(failing);
        await shows({ chosen: "✕ Doble · tres" });
        await panel.write(PASSING, { fit: false });
        await shows({ chosen: "○ Doble", tests: LISTS.unrun, status: "Sin ejecución", counter: "Paso 0/0", description: null });
        assert.deepEqual((await state("panel.playback()")).visited, [], "Quedó el recorrido anterior");
        await run(passing, "correct");
        await shows({ chosen: "✓ Doble · tres", status: "Pasó", description: "Saliendo de ProbarDoble" });
    }, { draws: 1 });
    await check("con otra función aislada, se vuelve al diagrama completo", async () => {
        const isolate = value => state(`panel.choose("Flujo visible", ${JSON.stringify(value)})`);
        const scope = () => state(`panel.document.querySelector('[aria-label="Flujo visible"]').value`);
        const drawn = async action => { await state("panel.expectRender()"); await action(); await panel.rendered(); };
        await drawn(() => isolate("function_ProbarSuma"));
        await drawn(() => run(failing));
        await shows({ chosen: "✕ Doble · tres" });
        assert.equal(await scope(), "__all__");
        // Aislar la suya sí se respeta, y muestra los mismos pasos.
        const { counter } = await bar();
        await drawn(() => isolate("function_ProbarDoble"));
        await shows({ counter });
        await drawn(() => pick("Suma"));
        await shows({ chosen: "✓ Suma" });
        assert.equal(await scope(), "__all__");
    }, { draws: 4 });
    await check("un programa que no se pudo ejecutar no inventa resultados", async () => {
        finish(start(), "error");
        await shows({ status: "Error", tests: LISTS.unrun, counter: "Paso 0/0", runs: true });
        const traceId = start();
        await shows({ status: "Ejecutando" });
        trace.requestCancellation(traceId);
        trace.cancel(traceId);
        await shows({ status: "Interrumpido", tests: LISTS.unrun });
    });
    await check("en un panel estrecho la barra ocupa dos filas y nada queda encima", async () => {
        const wordy = { ...failing[1], caseName: "un caso con un nombre bastante más largo que los demás", steps: { ...failing[1].steps, isTruncated: true } };
        await run([failing[0], wordy, ...failing.slice(2)]);
        try {
            for (const width of [740, 560, 420]) {
                await driver.resize(width, 700);
                await settle();
                const covered = await state(`(() => {
                    const box = selector => { const item = panel.document.querySelector(selector); return item && panel.rect(item); };
                    const toolbar = box(".diagram-execution-toolbar");
                    return [".diagram-includes-pill", ".diagram-minimap"].filter(selector => {
                        const other = box(selector);
                        return other && other.bottom > toolbar.top && other.top < toolbar.bottom && other.right > toolbar.left && other.left < toolbar.right;
                    }).concat([...panel.document.querySelectorAll(".diagram-execution-toolbar :is(select, .execution-status, .execution-counter)")]
                        .filter(item => panel.rect(item).right > toolbar.right || panel.rect(item).left < toolbar.left).map(item => item.className));
                })()`);
                assert.deepEqual(covered, [], `Con ${width} px`);
            }
        } finally { await driver.resize(1200, 900); }
    });
    await check("con cientos de casos la lista se desplaza por dentro", async () => {
        const template = failing[2];
        const outcomes = Array.from({ length: 600 }, (_, caseIndex) => ({ ...template, caseIndex, caseName: `caso ${caseIndex}` }));
        const started = Date.now(), traceId = start();
        for (const result of outcomes) { trace.accept(traceId, { type: "test", result }); }
        finish(traceId, "correct");
        await until(async () => (await bar()).tests.length === 602, "Faltan casos.");
        const elapsed = Date.now() - started;
        await driver.click(await state('panel.center(".execution-test-select")'));
        await until(() => state('panel.document.querySelector(".execution-test-select").matches(":open")'), "No se abrió.");
        const [height, toolbar] = await state(`(() => {
            const boxes = [...panel.document.querySelector(".execution-test-select").options].map(option => option.getBoundingClientRect());
            const visible = boxes.filter(box => panel.document.elementFromPoint(box.left + 20, box.top + box.height / 2)?.closest("option"));
            return [visible.at(-1).bottom - visible[0].top, panel.document.querySelector(".diagram-execution-toolbar").getBoundingClientRect().top];
        })()`);
        await driver.press("Escape");
        assert.ok(height > 100 && height <= 320 && toolbar > height, `Alto de la lista: ${height}`);
        return { milliseconds: elapsed };
    });
    return { results, problems };
}

const programs = await Promise.all([
    runPanels({ browser, shards: SHARDS, source: SOURCE, workspace: { main: MAIN, files: FILES }, exercise, size: [1200, 900] }),
    // Con otro nombre es un programa, aunque sus funciones se llamen igual.
    runPanels({ browser, source: SOURCE, workspace: { main: "C:/p/orden.clrs", files: FILES }, size: [1200, 900], async exercise(panel) {
        const results = new Map(), problems = [];
        try {
            await panel.trace.start({ sourcePath: "C:/p/orden.clrs", documentVersion: panel.session.version });
            await panel.until(() => panel.state('panel.document.querySelector(".execution-status").textContent.trim() === "Ejecutando"'), "No empezó.");
            assert.equal(await panel.state('panel.document.querySelector(".execution-test-select")'), null);
            results.set("un programa no tiene lista de pruebas", true);
        } catch (error) { problems.push("un programa no tiene lista de pruebas: " + error.message); }
        return { results, problems };
    } })
]);
const outcome = {
    results: new Map(programs.flatMap(({ results }) => [...results])), problems: programs.flatMap(({ problems }) => problems),
    seconds: Math.max(...programs.map(({ seconds }) => seconds))
};
if (values.verbose) { console.log([...outcome.results]); }
process.exitCode = reportPanels(outcome) ? 1 : 0;
