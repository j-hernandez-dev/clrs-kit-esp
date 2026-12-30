import nodeTest from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { readTestSteps } from "../src/testing/index.js";
import { WITHOUT_SDK } from "./support/InstalledSdk.js";
import { find, list, openPanel, ROOT, states } from "./support/TestPanelHarness.js";

const test = (name, ...rest) => nodeTest(name, { skip: WITHOUT_SDK, ...(rest.length > 1 ? rest[0] : {}) }, rest.at(-1));

/**
 * Depurar desde el panel de pruebas: una sesión para lo elegido, con pausas y
 * variables. Quien depura es CLRS SDK, de verdad.
 */

const FILE = "orden.prueba.clrs";
const LIBRARY = "cuenta.clrs";
const FILES = Object.freeze({
    [FILE]: [
        "incluir \"clrs.lib.tst\"", "incluir \"./cuenta.clrs\"", "base = 10", "",
        "CasosDoble()", "    filas = [[\"dos\", 2, 4], [\"tres\", 3, 7]]", "    retornar filas", "",
        "ProbarDoble(caso, n, esperado)", "    escribir \"probando\", caso", "    AfirmarIgual(esperado, Doble(n))", "",
        "ProbarBase()", "    total = base + 1", "    AfirmarIgual(11, total)", ""
    ].join("\n"),
    [LIBRARY]: "Doble(n)\n    r = n * 2\n    retornar r\n"
});
const at = (name, ...lines) => ({ path: path.join(ROOT, name), lines });

/**
 * Depura esas pruebas. En cada pausa se anota dónde está y qué variables hay,
 * y se da la orden siguiente; sin más órdenes, continúa.
 */
async function debug({ labels = [], breakpoints = [], commands = [], files = FILES, ...options } = {}) {
    const stops = [];
    const failures = [];
    const onEvent = (message, session) => {
        if (message.event !== "stopped") { return; }

        void (async () => {
            const { body: { stackFrames } } = await session.request("stackTrace", {});
            const { body: { scopes } } = await session.request("scopes", { frameId: stackFrames[0].id });
            const variables = {};

            for (const { variablesReference } of scopes) {
                const { body } = await session.request("variables", { variablesReference });
                for (const { name, value } of body.variables) { variables[name] = value; }
            }
            stops.push({
                reason: message.body.reason, description: message.body.description, variables,
                stack: stackFrames.map(({ name, line, source }) => `${name} ${source.name}:${line}`)
            });
            await (commands[stops.length - 1] ?? (() => session.request("continue")))(session);
        })().catch(error => failures.push(error));
    };
    const panel = await openPanel(files, { debug: { breakpoints, onEvent, ...options } });
    const items = labels.map(label => find(panel.tree, FILE, ...[label].flat()));

    await panel.runner.run(items.length === 0 ? {} : { include: items }, options.token, { isDebugging: true });
    // La sesión se cierra con el último aviso, justo después.
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(failures, []);

    return { ...panel, stops, run: panel.vscode.runs.at(-1), sessions: panel.vscode.api.debug.sessions };
}

test("se detiene en los puntos de interrupción, con la pila y las variables", async () => {
    const { stops, sessions, run, errors } = await debug({
        labels: ["Doble"], breakpoints: [at(FILE, 11), at(LIBRARY, 3)]
    });

    assert.deepEqual(errors, []);
    assert.deepEqual(stops.map(({ reason, stack }) => [reason, stack[0]]), [
        ["breakpoint", `ProbarDoble ${FILE}:11`], ["breakpoint", `Doble ${LIBRARY}:3`],
        ["breakpoint", `ProbarDoble ${FILE}:11`], ["breakpoint", `Doble ${LIBRARY}:3`]
    ]);
    // Dentro de la función probada se ve desde qué prueba se la llamó.
    assert.equal(stops[1].stack[1], `ProbarDoble ${FILE}:11`);
    assert.deepEqual([stops[0].variables.caso, stops[0].variables.n], ["\"dos\"", "2"]);
    assert.deepEqual([stops[3].variables.n, stops[3].variables.r], ["3", "6"]);

    // Una sola sesión para todos los casos, con el resultado de cada uno.
    assert.equal(sessions.length, 1);
    assert.deepEqual([sessions[0].configuration.name, sessions[0].isTerminated], [`Pruebas: ${FILE}`, true]);
    assert.deepEqual(states(run), { dos: "passed", tres: "failed" });
    assert.equal(run.isEnded, true);
    // «Reiniciar» repite esta ejecución del panel.
    assert.equal(sessions[0].options.testRun, run);
    // Lo que escribe la prueba sale en la consola de depuración.
    assert.match(sessions[0].output, /^Depurando las pruebas[^]*probando dos\n[^]*probando tres\n[^]*Alguna prueba no pasó/u);
});

test("sin puntos de interrupción se detiene al empezar cada prueba, no al cargar el archivo", async () => {
    // Uno en un archivo ajeno a las pruebas no cuenta: ahí no se detendría nunca.
    const { stops } = await debug({ labels: ["Doble", "Base"], breakpoints: [at("ajeno.clrs", 1)] });

    assert.deepEqual(stops.map(({ reason, stack }) => [reason, stack[0]]), [
        ["entry", `ProbarDoble ${FILE}:10`], ["entry", `ProbarDoble ${FILE}:10`], ["entry", `ProbarBase ${FILE}:14`]
    ]);
    assert.equal(stops[0].description, "Detenido al empezar la prueba.");
});

test("se avanza paso a paso, y el último paso no se arrastra al caso siguiente", async () => {
    const step = name => session => session.request(name);
    const { stops, run, resultStore, vscode } = await debug({
        labels: ["Doble"], breakpoints: [at(FILE, 10)], commands: [step("next"), step("stepIn"), step("stepOut"), step("next"), step("next")]
    });

    assert.deepEqual(stops.map(({ reason, stack }) => `${reason} ${stack[0]}`), [
        `breakpoint ProbarDoble ${FILE}:10`, `step ProbarDoble ${FILE}:11`, `step Doble ${LIBRARY}:2`,
        // Salir de «Doble» termina la prueba: ya no quedan líneas en ella.
        `breakpoint ProbarDoble ${FILE}:10`, `step ProbarDoble ${FILE}:11`
    ]);
    assert.deepEqual(states(run), { dos: "passed", tres: "failed" });
    // Las pausas no son pasos: en el diagrama se ven los mismos que al ejecutar.
    const { results } = resultStore.getSnapshot(vscode.uris.get(FILE).fsPath);
    assert.deepEqual(results.map(({ caseName, steps }) => [caseName, readTestSteps(steps).map(({ location }) => location.startLine)]),
        [["dos", [9, 10, 11, 1, 2, 3, 11, 11]], ["tres", [9, 10, 11, 1, 2, 3, 11, 11]]]);
});

test("se puede depurar un solo caso, y pausar también el código que da los casos", async () => {
    const first = await debug({ labels: ["Doble"], breakpoints: [at(FILE, 3, 6, 14)] });

    // El archivo se carga y los casos se piden de nuevo en cada uno.
    assert.deepEqual(first.stops.map(({ stack }) => stack[0].split(":").at(-1)), ["3", "6", "3", "6"]);

    const { runner, vscode, tree } = first;
    await runner.run({ include: [find(tree, FILE, "Doble", "tres")] }, undefined, { isDebugging: true });
    assert.deepEqual(states(vscode.runs.at(-1)), { tres: "failed" });
    assert.deepEqual(list(find(tree, FILE, "Doble").children).map(item => item.label), ["dos", "tres"]);
});

test("una pausa no tiene límite de tiempo, y detener la sesión cancela el resto", async () => {
    const { stops, sessions, run } = await debug({
        labels: ["Doble", "Base"], breakpoints: [at(FILE, 11)],
        commands: [
            // Más de lo que duraría una prueba sin depurador.
            async session => { await new Promise(resolve => setTimeout(resolve, 5600)); await session.request("continue"); },
            session => session.request("disconnect")
        ]
    });

    assert.equal(stops.length, 2);
    assert.deepEqual(states(run), { dos: "passed", tres: "started", Base: "enqueued" });
    assert.match(sessions[0].output, /La ejecución CLRS fue detenida/u);
    assert.deepEqual([sessions[0].isTerminated, run.isEnded], [true, true]);
});

test("cancelar desde el panel también cierra la sesión", async () => {
    let cancel;
    const { sessions, run } = await debug({
        labels: ["Base"], commands: [async () => cancel()],
        token: { isCancellationRequested: false, onCancellationRequested(callback) { cancel = callback; return { dispose() {} }; } }
    });

    assert.deepEqual(states(run), { Base: "started" });
    assert.equal(sessions[0].isTerminated, true);
});

test("si la sesión no se abre, o el programa tiene errores, se dice y no queda nada pendiente", async () => {
    const refused = await debug({ labels: ["Base"], starts: false });

    assert.deepEqual(refused.run.events.at(-1)[2].map(({ message }) => message), ["VS Code no pudo iniciar la sesión de depuración."]);
    assert.equal(refused.run.isEnded, true);

    const broken = await debug({ files: { ...FILES, [FILE]: FILES[FILE].replace("base + 1", "noExiste") } });

    assert.deepEqual(broken.run.events.at(-1)[2].map(({ message }) => message), ["El identificador «noExiste» no está definido."]);
    // Quien lo descubre es el SDK, con la sesión ya abierta: se cierra enseguida.
    assert.deepEqual(broken.sessions.map(({ isTerminated }) => isTerminated), [true]);
    assert.equal(broken.stops.length, 0);
});

test("un archivo recién guardado se depura aunque el panel no lo conozca todavía", async () => {
    const onEvent = (message, session) => { if (message.event === "stopped") { void session.request("continue"); } };
    const { vscode, runner, errors } = await openPanel({ "a.clrs": "escribir 1" }, { debug: { onEvent } });
    const file = path.join(ROOT, "nuevo.prueba.clrs");

    vscode.files["nuevo.prueba.clrs"] = "incluir \"clrs.lib.tst\"\nProbarNuevo()\n    AfirmarIgual(1, 1)\n";
    await runner.debugFile(file);
    assert.deepEqual(vscode.shown, [["document", file]]);
    for (const deadline = Date.now() + 20000; vscode.runs[0]?.isEnded !== true && Date.now() < deadline;) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(states(vscode.runs[0]), { Nuevo: "passed" });
    assert.equal(vscode.runs[0].request.profile, runner.debugProfile);
    assert.equal(vscode.api.debug.sessions.length, 1);

    // Y si no tiene pruebas, se dice en vez de no hacer nada.
    vscode.files["nuevo.prueba.clrs"] = "incluir \"clrs.lib.tst\"\n";
    await runner.debugFile(file);
    assert.match(vscode.shown.at(-1)[1], /no tiene pruebas/u);
    assert.equal(vscode.runs.length, 1);
});
