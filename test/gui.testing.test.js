import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { CLRSTestExecutor, CLRSNodeTestProcessRunner, createCLRSTestSuite } from "../src/testing/index.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { GuiDependencyError } from "../src/infrastructure/gui/GuiDependencyError.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { expectedOutput, scenarioNamed, scenarioSource } from "./fixtures/gui/ScenarioRunner.js";

function setup(overrides = {}) {
    const prepared = [], processes = [];
    const analysis = new DocumentAnalysisService({ languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost: ast => new CostAnalysisVisitor().costAnalysis(ast) });
    const generator = new JavaScriptGenerator();
    const preparation = new GuiRuntimePreparation({ dependencyManager: { async ensure(request) {
        prepared.push(request);
        return { entryUrl: new URL("./fixtures/gui/binding-testing-stub.mjs", import.meta.url).href,
            nodeExecutable: process.execPath, version: "4.1.1", gtkVersion: "4.10" };
    } } });
    const runner = new CLRSNodeTestProcessRunner({ ...overrides.runnerOptions, spawn(command, args, options) {
        const child = spawn(command, args, options);
        processes.push({ command, args, options, child }); return child;
    } });
    const executor = new CLRSTestExecutor({ documentAnalysisService: analysis, javaScriptGenerator: generator,
        processRunner: runner, runtimePreparation: preparation, ...overrides });
    return { analysis, generator, preparation, runner, executor, prepared, processes };
}
// El límite solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
const suite = (expected = "1\n", count = 1, timeoutMs = 60000) => createCLRSTestSuite({ id: "gui-suite", name: "GUI",
    programPath: "programa.clrs", cases: Array.from({ length: count }, (_, index) => ({ id: `caso-${index}`, name: `Caso ${index}`,
        input: { stdin: "" }, expectation: { stdout: expected }, timeoutMs })) });
const run = (s, sourceCode, expected = "1\n", count = 1, timeoutMs = undefined) => s.executor.execute({ suite: suite(expected, count, timeoutMs), sourceCode, seed: 45 });
// Cabecera de las fuentes que usan la interfaz.
const GUI = 'incluir "clrs.lib.gui"\n';
const callbackSource = GUI + 'CAMBIO(id, texto)\n    escribir texto\nPrincipal()\n    Ventana("v", "Prueba")\n    CampoEntrada("e")\n    Conectar("e", "cambio", CAMBIO)\n    Establecer("e", "texto", "hola")\n    Cerrar("v")';

test("GUI pruebas: runtime productivo, callbacks, cobertura y aislamiento por caso", async () => {
    const s = setup();
    const result = await run(s, callbackSource, "hola\n", 2);
    assert.equal(s.prepared.length, 1);
    assert.equal(result.summary.passed, 2, JSON.stringify(result));
    for (const item of result.results) {
        assert.equal(item.coverage.complete, true);
        assert.ok(item.coverage.points.some(point => point.name === "CAMBIO" && point.hitCount === 1));
    }
    assert.notEqual(s.processes[0].options.cwd, s.processes[1].options.cwd);
    for (const item of s.processes) {
        assert.equal(item.command, process.execPath);
        assert.equal(item.options.shell, false); assert.equal(item.options.windowsHide, true);
        assert.equal(item.child.exitCode, 0);
        await assert.rejects(access(item.options.cwd));
    }
});

test("GUI pruebas: un programa con todos los componentes se prueba completo", async () => {
    const inventory = scenarioNamed("library-inventory"), result = await run(setup(), await scenarioSource(inventory), expectedOutput(inventory));
    assert.equal(result.summary.passed, 1, JSON.stringify(result.results[0]).slice(0, 2000));
});

test("GUI pruebas: registrar un callback no acredita su ejecución ni su cobertura", async () => {
    const s = setup();
    const result = await run(s, callbackSource.replace('    Establecer("e", "texto", "hola")\n', ''), "");
    assert.equal(result.summary.passed, 1);
    assert.ok(result.results[0].coverage.points.some(point => point.name === "CAMBIO" && point.hitCount === 0));
});

test("GUI pruebas: cancelación de FileDialog retorna NULO y limpia el runtime", async () => {
    const result = await run(setup(), GUI + 'Principal()\n    DialogoArchivo("f")\n    ruta = AbrirArchivo("f", NULO)\n    escribir ruta == NULO', "true\n");
    assert.equal(result.summary.passed, 1, JSON.stringify(result));
});

test("GUI pruebas: errores de API conservan diagnóstico y línea CLRS", async () => {
    const result = await run(setup(), GUI + 'Principal()\n    CampoEntrada("e")\n    CampoEntrada("e")');
    const failure = result.results[0].failure;
    assert.equal(result.summary.errored, 1);
    assert.match(result.results[0].stderr, /Ya existe un componente con ese identificador/);
    assert.equal(failure.location.startLine, 4);
});

test("GUI pruebas: timeout de ventana y cancelación detienen el proceso y limpian temporales", async () => {
    const s = setup();
    const sourceCode = GUI + 'Principal()\n    Ventana("v", "Pendiente")\n    Mostrar("v")';
    const result = await s.executor.execute({ sourceCode, suite: suite("", 1, 5000) });
    assert.equal(result.results[0].failure.kind, "timeout");
    assert.equal(result.results[0].coverage.complete, false);
    assert.ok(s.processes[0].child.exitCode != null || s.processes[0].child.signalCode != null);
    await assert.rejects(access(s.processes[0].options.cwd));
    const controller = new AbortController();
    const cancelSetup = setup();
    const promise = cancelSetup.executor.execute({ sourceCode, suite: suite("", 2), signal: controller.signal });
    const timer = setTimeout(() => controller.abort(), 600);
    const cancelled = await promise; clearTimeout(timer);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelSetup.processes.length, 1);
    await assert.rejects(access(cancelSetup.processes[0].options.cwd));
});

test("GUI pruebas: consola, fuente inválida y cancelación previa no aprovisionan GTK", async () => {
    const s = setup();
    assert.equal((await run(s, 'Principal()\n    escribir 1')).summary.passed, 1);
    assert.equal((await run(s, GUI + 'Principal()\n    CampoEntrada(1)')).status, "source-invalid");
    const controller = new AbortController(); controller.abort();
    assert.equal((await s.executor.execute({ sourceCode: callbackSource, suite: suite(), signal: controller.signal })).status, "cancelled");
    assert.equal(s.prepared.length, 0);
});

test("GUI pruebas: incluir la biblioteca sin usarla prepara GTK y termina", async () => {
    const s = setup();
    assert.equal((await run(s, GUI + 'Principal()\n    escribir 1')).summary.passed, 1);
    assert.equal(s.prepared.length, 1);
});

test("GUI pruebas: cancelación alcanza los probes descendientes y espera el cierre", async () => {
    const controller = new AbortController();
    let descendant;
    const runner = new CLRSNodeTestProcessRunner({ spawn(command, args, options) {
        const child = spawn(command, args, options);
        child.stdout.on("data", chunk => {
            const pid = Number(String(chunk).trim());
            if (Number.isSafeInteger(pid) && pid > 0) { descendant = pid; controller.abort(); }
        });
        return child;
    } });
    try {
        const result = await runner.run({ gui: true, stdin: "", timeoutMs: 10000, signal: controller.signal,
            programCode: 'import { spawn } from "node:child_process"; const probe = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", windowsHide: true }); console.log(probe.pid); setInterval(() => {}, 1000);' });
        assert.equal(result.status, "cancelled");
        assert.ok(descendant);
        assert.throws(() => process.kill(descendant, 0), error => error.code === "ESRCH");
    } finally {
        if (descendant) { try { process.kill(descendant, "SIGKILL"); } catch { /* Ya terminó. */ } }
    }
});

test("GUI pruebas: un diálogo pendiente agota el tiempo sin fabricar entrada humana", async () => {
    const result = await run(setup(), GUI + 'Principal()\n    DialogoArchivo("f")\n    Establecer("f", "titulo", "pendiente")\n    ruta = AbrirArchivo("f", NULO)\n    escribir "no alcanzado"', "", 1, 5000);
    assert.equal(result.results[0].failure.kind, "timeout");
    assert.equal(result.results[0].stdout, "");
    assert.equal(result.results[0].coverage.complete, false);
});

test("GUI pruebas: fallo privado y cancelación durante preparación no arrancan casos", async () => {
    const s = setup({ runtimePreparation: { async prepare() { throw new GuiDependencyError("CLRS_GUI_DEP_GTK_NOT_FOUND", new Error("interno secreto")); } } });
    const result = await run(s, callbackSource, "", 2);
    assert.equal(result.summary.errored, 2);
    assert.equal(result.results[0].failure.kind, "start-failure");
    assert.equal(result.results[0].failure.code, "CLRS_GUI_DEP_GTK_NOT_FOUND");
    assert.doesNotMatch(JSON.stringify(result), /interno secreto/);
    assert.equal(s.processes.length, 0);
    const controller = new AbortController();
    const cancelled = setup({ runtimePreparation: { async prepare({ signal }) {
        assert.equal(signal, controller.signal); controller.abort(); throw new GuiDependencyError("CLRS_GUI_DEP_CANCELLED");
    } } });
    assert.equal((await cancelled.executor.execute({ sourceCode: callbackSource, suite: suite(), signal: controller.signal })).status, "cancelled");
    assert.equal(cancelled.processes.length, 0);
});

test("GUI pruebas: entorno gráfico selectivo y Node validado sin credenciales ni inyección", async () => {
    const s = setup({ runnerOptions: { environment: { ...process.env, DISPLAY: ":77", WAYLAND_DISPLAY: "wayland-test",
        NODE_OPTIONS: "--invalid", NODE_PATH: "privado", OPENAI_API_KEY: "secreto", GSETTINGS_SCHEMA_DIR: "externo" } } });
    await run(s, 'Principal()\n    escribir 1');
    await run(s, GUI + 'Principal()\n    EstablecerModoTema("claro")\n    escribir 1');
    assert.equal(s.processes[0].options.env.DISPLAY, undefined);
    assert.equal(s.processes[1].options.env.DISPLAY, ":77");
    for (const key of ["NODE_OPTIONS", "NODE_PATH", "OPENAI_API_KEY", "GSETTINGS_SCHEMA_DIR"]) {
        assert.equal(s.processes[1].options.env[key], undefined);
    }
    await assert.rejects(s.runner.run({ programCode: "void 0;", stdin: "", timeoutMs: 5000, nodeExecutable: "node --bad" }),
        error => error.code === "CLRS_TEST_PROCESS_REQUEST_INVALID");
});
