import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access } from "node:fs/promises";

import { RunTestsUseCase } from "../src/application/usecases/RunTestsUseCase.js";
import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { GuiDependencyError } from "../src/infrastructure/gui/GuiDependencyError.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { collectTestCoverage, TestExecutor, TestSessionProcess } from "../src/testing/index.js";
import { expectedOutput, scenarioNamed, scenarioSource } from "./fixtures/gui/ScenarioRunner.js";

/**
 * Probar programas gráficos. Sólo GTK es un doble: la generación, el runtime,
 * la preparación y los procesos son los reales.
 */

const PROGRAM = "/p/programa.clrs";
const GUI = "incluir \"clrs.lib.gui\"\n";
const TESTS = "incluir \"clrs.lib.tst\"\nincluir \"./programa.clrs\"\n";
/** La prueba de un programa completo por lo que escribe. */
const outputTest = (lines, name = "ProbarPrograma") =>
    `${name}()\n    Principal()\n    AfirmarIgual([${lines.map(line => JSON.stringify(line)).join(", ")}], ObtenerSalida())\n`;
const CALLBACK = `${GUI}AlCambiar(id, texto)\n    escribir texto\nPrincipal()\n    Ventana("v", "Prueba")\n    CampoEntrada("e")\n` +
    "    Conectar(\"e\", \"cambio\", AlCambiar)\n    Establecer(\"e\", \"texto\", \"hola\")\n    Cerrar(\"v\")\n";

function setup({ limits = { stepMs: 60000 }, preparation, ...options } = {}) {
    const prepared = [];
    const processes = [];
    const runtimePreparation = preparation ?? new GuiRuntimePreparation({ dependencyManager: { async ensure(request) {
        prepared.push(request);
        return {
            entryUrl: new URL("./fixtures/gui/binding-testing-stub.mjs", import.meta.url).href,
            nodeExecutable: process.execPath, version: "4.1.1", gtkVersion: "4.10"
        };
    } } });
    const sessionProcess = new TestSessionProcess({ ...options, limits, spawn(command, args, spawnOptions) {
        const child = spawn(command, args, spawnOptions);

        processes.push({ command, options: spawnOptions, child });
        return child;
    } });

    return { prepared, processes, async run(program, tests, request) {
        const compilationService = new CompilationService({ sourceResolver: new MemorySourceResolver({ [PROGRAM]: program }), runtimePreparation });
        const { ok, value, errors } = await new RunTestsUseCase({
            compilationService,
            testExecutor: new TestExecutor({ generator: compilationService.generator, runtimePreparation, sessionProcess })
        }).execute({ sourceCode: TESTS + tests, sourcePath: "/p/programa.prueba.clrs", workingDirectory: null, measuresCoverage: true, ...request });

        if (!ok) { return { errors }; }

        const { results, coveragePoints } = value;
        const coverage = collectTestCoverage(coveragePoints, results.map(result => result.coverage)).get(PROGRAM);

        return { ...value, results, coverage, statuses: results.map(({ status }) => status),
            hits: name => coverage.points.find(point => point.name === name).hitCount };
    } };
}

const isClosed = ({ child }) => child.exitCode != null || child.signalCode != null;

test("GUI pruebas: runtime productivo, callbacks, cobertura y aislamiento por caso", async () => {
    const { run, prepared, processes } = setup();
    const outcome = await run(CALLBACK, outputTest(["hola"], "ProbarUno") + outputTest(["hola"], "ProbarDos"));

    assert.deepEqual(outcome.statuses, ["passed", "passed"], outcome.results.map(({ message }) => message).join("\n"));
    assert.deepEqual([outcome.hits("AlCambiar"), outcome.coverage.complete], [2, true]);
    // GTK se prepara una vez; cada prueba usa su proceso y su carpeta.
    assert.deepEqual([prepared.length, processes.length], [1, 2]);
    assert.notEqual(processes[0].options.cwd, processes[1].options.cwd);
    for (const { command, options, child } of processes) {
        assert.deepEqual([command, options.shell, options.windowsHide, child.exitCode], [process.execPath, false, true, 0]);
        await assert.rejects(access(options.cwd));
    }
});

test("GUI pruebas: un programa con todos los componentes se prueba completo", async () => {
    const inventory = scenarioNamed("library-inventory");
    const outcome = await setup().run(await scenarioSource(inventory), outputTest(expectedOutput(inventory).trimEnd().split("\n")));

    assert.deepEqual(outcome.statuses, ["passed"], outcome.results[0].message?.slice(0, 2000));
});

test("GUI pruebas: registrar un callback no acredita su ejecución ni su cobertura", async () => {
    const outcome = await setup().run(CALLBACK.replace("    Establecer(\"e\", \"texto\", \"hola\")\n", ""), outputTest([]));

    assert.deepEqual([outcome.statuses, outcome.hits("AlCambiar")], [["passed"], 0]);
});

test("GUI pruebas: cancelar un diálogo de archivo retorna NULO y limpia el runtime", async () => {
    const outcome = await setup().run(`${GUI}Elegir()\n    DialogoArchivo("f")\n    retornar AbrirArchivo("f", NULO)\n`,
        "ProbarElegir()\n    AfirmarIgual(NULO, Elegir())\n");

    assert.deepEqual(outcome.statuses, ["passed"], outcome.results[0].message);
});

test("GUI pruebas: dos respuestas a una misma operación van una detrás de otra, como en el programa", async () => {
    // Las dos pueden abrir un diálogo; en el programa ninguna se interrumpe si no lo abre.
    const answer = (name, parameters) => `${name}(${parameters})\n    para i = 1 hasta 2\n        Establecer("e", "texto", "${name}" + i)\n        escribir "${name}", Obtener("e", "texto")\n` +
        "    si a == \"ayuda\"\n        x = AbrirArchivo(\"f\", NULO)\n";
    const outcome = await setup().run(`${GUI}${answer("AlEscribir", "id, a")}${answer("AlElegir", "id, a")}Principal()\n    Etiqueta("e", "")\n    DialogoArchivo("f")\n` +
        "    CuadroCombinado(\"c\", [\"Uno\"])\n    Conectar(\"c\", \"cambio\", AlEscribir)\n    Conectar(\"c\", \"seleccion_cambiada\", AlElegir)\n    Establecer(\"c\", \"texto\", \"Uno\")\n",
    outputTest(["AlEscribir AlEscribir1", "AlEscribir AlEscribir2", "AlElegir AlElegir1", "AlElegir AlElegir2"]));

    assert.deepEqual(outcome.statuses, ["passed"], outcome.results[0].message);
});

test("GUI pruebas: los errores de la interfaz conservan su mensaje y su línea del programa", async () => {
    const { results: [result] } = await setup().run(`${GUI}Principal()\n    CampoEntrada("e")\n    CampoEntrada("e")\n`, outputTest([]));

    assert.equal(result.status, "errored");
    assert.match(result.message, /Ya existe un componente con ese identificador/u);
    assert.deepEqual([result.location.sourcePath, result.location.startLine], [PROGRAM, 4]);
});

test("GUI pruebas: una respuesta que no termina y cancelar cierran el proceso y retiran sus archivos", async () => {
    const program = `${GUI}Pendiente()\n    DialogoArchivo("f")\n    Establecer("f", "titulo", "pendiente")\n    ruta = AbrirArchivo("f", NULO)\n    escribir "no alcanzado"\n`;
    // El límite cuenta desde que la prueba empieza, no desde que arranca su proceso.
    const slow = setup({ limits: { stepMs: 1000 } });
    // Nadie responde el diálogo: las pruebas no inventan la respuesta de una persona.
    const outcome = await slow.run(program, "ProbarPendiente()\n    Pendiente()\n");

    assert.deepEqual([outcome.statuses, outcome.results[0].output, outcome.results[0].coverage], [["timed-out"], "", null]);
    assert.ok(isClosed(slow.processes[0]));
    await assert.rejects(access(slow.processes[0].options.cwd));

    const controller = new AbortController();
    const stopped = setup();
    const cancelled = await stopped.run(program, "ProbarA()\n    Pendiente()\nProbarB()\n    Pendiente()\n", {
        signal: controller.signal, onStart: () => controller.abort()
    });

    assert.deepEqual([cancelled.isCancelled, cancelled.results.length, stopped.processes.length], [true, 0, 1]);
    assert.ok(isClosed(stopped.processes[0]));
    await assert.rejects(access(stopped.processes[0].options.cwd));
});

test("GUI pruebas: sin interfaz, con errores o ya canceladas no preparan GTK", async () => {
    const { run, prepared, processes } = setup();

    assert.deepEqual((await run("Principal()\n    escribir 1\n", outputTest(["1"]))).statuses, ["passed"]);
    assert.match((await run(`${GUI}Principal()\n    CampoEntrada(1)\n`, outputTest([]))).errors[0].publicMessage, /./u);
    assert.equal((await run(CALLBACK, outputTest(["hola"]), { signal: AbortSignal.abort() })).isCancelled, true);
    assert.deepEqual([prepared.length, processes.length], [0, 1]);
});

test("GUI pruebas: incluir la biblioteca sin usarla prepara GTK y termina", async () => {
    const { run, prepared } = setup();

    assert.deepEqual((await run(`${GUI}Principal()\n    escribir 1\n`, outputTest(["1"]))).statuses, ["passed"]);
    assert.equal(prepared.length, 1);
});

function isListed(pid) {
    try { return process.kill(pid, 0); } catch { return false; }
}

test("GUI pruebas: cancelar alcanza a los procesos que abrió el programa y espera su cierre", async () => {
    const controller = new AbortController();
    let descendant = null;

    try {
        const { status } = await new TestSessionProcess().run({
            gui: true, signal: controller.signal, plan: {},
            onMessage: ({ pid }) => { descendant = pid; controller.abort(); },
            // En lugar de un programa: abre otro proceso, dice cuál es y se queda esperando.
            programCode: `import { spawn } from "node:child_process"; import { writeSync } from "node:fs";
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true });
writeSync(3, JSON.stringify({ type: "load", pid: child.pid }) + "\\n");
await new Promise(() => { setInterval(() => {}, 1000); });
export const loadTestProgram = null;`
        });

        assert.equal(status, "cancelled");
        assert.ok(Number.isInteger(descendant));
        // En Linux, uno que ya terminó sigue en la lista hasta que el sistema lo retira.
        for (let attempt = 0; attempt < 100 && isListed(descendant); attempt += 1) { await delay(50); }
        assert.equal(isListed(descendant), false);
    } finally {
        if (descendant != null) { try { process.kill(descendant, "SIGKILL"); } catch { /* Ya terminó. */ } }
    }
});

test("GUI pruebas: si GTK no se puede preparar, cada prueba lo dice sin detalles internos y no se abre nada", async () => {
    const failing = setup({ preparation: { async prepare() {
        throw new GuiDependencyError("CLRS_GUI_DEP_GTK_NOT_FOUND", new Error("interno secreto"));
    } } });
    const outcome = await failing.run(CALLBACK, outputTest([], "ProbarUno") + outputTest([], "ProbarDos"));

    assert.deepEqual(outcome.statuses, ["errored", "errored"]);
    assert.match(outcome.results[0].message, /GTK/u);
    assert.doesNotMatch(JSON.stringify(outcome.results), /interno secreto/u);
    assert.equal(failing.processes.length, 0);

    const controller = new AbortController();
    const cancelled = setup({ preparation: { async prepare({ signal }) {
        assert.equal(signal, controller.signal);
        controller.abort();
        throw new GuiDependencyError("CLRS_GUI_DEP_CANCELLED");
    } } });

    assert.equal((await cancelled.run(CALLBACK, outputTest([]), { signal: controller.signal })).isCancelled, true);
    assert.equal(cancelled.processes.length, 0);
});

test("GUI pruebas: sólo un programa gráfico recibe la pantalla, y ninguno las credenciales", async () => {
    const { run, processes } = setup({ environment: {
        ...process.env, DISPLAY: ":77", WAYLAND_DISPLAY: "wayland-test",
        NODE_OPTIONS: "--invalid", NODE_PATH: "privado", OPENAI_API_KEY: "secreto", GSETTINGS_SCHEMA_DIR: "externo"
    } });

    await run("Principal()\n    escribir 1\n", outputTest(["1"]));
    await run(`${GUI}Principal()\n    EstablecerTema("claro")\n    escribir 1\n`, outputTest(["1"]));

    assert.deepEqual(processes.map(({ options }) => options.env.DISPLAY), [undefined, ":77"]);
    for (const { options: { env } } of processes) {
        for (const key of ["NODE_OPTIONS", "NODE_PATH", "OPENAI_API_KEY", "GSETTINGS_SCHEMA_DIR"]) { assert.equal(env[key], undefined, key); }
    }
});
