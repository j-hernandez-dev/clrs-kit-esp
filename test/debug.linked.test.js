import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

import { ExecutionControlFileSession } from "../extension/adapters/ExecutionControlFileSession.js";
import { BreakpointExpressionCompiler } from "../extension/debug/BreakpointExpressionCompiler.js";
import { CLRSDebugSources } from "../extension/debug/CLRSDebugSources.js";
import { CLRSDebugAdapter } from "../extension/debug/CLRSDebugAdapter.js";
import { CLRSDebugStateStore } from "../extension/debug/CLRSDebugStateStore.js";
import { localizeExecutionEvent, localizeTraceSteps } from "../extension/controllers/DiagramCommandController.js";
import { normalizeLocation } from "../src/runtime/ExecutionTraceProtocol.js";
import { buildProgramRuntime } from "../src/compiler/runtime/ProgramRuntimeSource.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { linkProgram } from "../src/language/linking/ProgramLinker.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import {
    CLRSNodeTestProcessRunner,
    CLRSTestExecutor,
    CLRSTestResultStatus,
    createCLRSTestSuite
} from "../src/testing/index.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";

/**
 * Bloque 8 de `incluir`: el depurador detiene, avanza y muestra la pila en
 * los archivos incluidos. Los breakpoints se distinguen por archivo aunque
 * compartan número de línea.
 */

// Igual que debug.execution.control: el arranque de dos procesos de Node
// tiene su propio margen; el comportamiento, 10 s desde la primera traza.
const STARTUP_LIMIT_MS = 60000;
const EVENT_LIMIT_MS = 10000;
const TEST_TIMEOUT_MS = STARTUP_LIMIT_MS + 30000;

const LIB = [
    "Doble(x)",
    "    temporal = x * 2",
    "    retornar temporal"
].join("\n");

const MAIN = [
    "incluir \"./lib/util.clrs\"",
    "dato = 3",
    "resultado = Doble(dato)",
    "escribir resultado",
    ""
].join("\n");

function createFixture(main = MAIN, lib = LIB) {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-debug-linked-"));

    mkdirSync(path.join(directory, "lib"));
    writeFileSync(path.join(directory, "programa.clrs"), main, "utf8");
    writeFileSync(path.join(directory, "lib", "util.clrs"), lib, "utf8");

    return {
        directory,
        sourcePath: path.join(directory, "programa.clrs"),
        libPath: path.join(directory, "lib", "util.clrs"),
        tracePath: path.join(directory, "trace.jsonl"),
        controlPath: path.join(directory, "control.json")
    };
}

function startRuntime(fixture) {
    const child = spawn(
        process.execPath,
        [
            path.resolve("src/compiler/CliEntry.js"),
            fixture.sourcePath,
            "--trace-file",
            fixture.tracePath,
            "--control-file",
            fixture.controlPath
        ],
        { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] }
    );
    const execution = { child, closed: false, stdout: "", stderr: "" };

    child.stdout.on("data", chunk => { execution.stdout += String(chunk); });
    child.stderr.on("data", chunk => { execution.stderr += String(chunk); });
    execution.close = new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", code => {
            execution.closed = true;
            resolve(code);
        });
    });

    return execution;
}

function readTrace(tracePath) {
    if (!existsSync(tracePath)) {
        return [];
    }

    return readFileSync(tracePath, "utf8").split("\n").filter(Boolean).flatMap(line => {
        try {
            return [JSON.parse(line)];
        } catch {
            return [];
        }
    });
}

async function waitForTrace(tracePath, cursor, predicate) {
    const begin = Date.now();
    let started = null;

    for (;;) {
        const events = readTrace(tracePath);
        const event = events.slice(cursor).find(predicate);

        if (event) {
            return { event, cursor: events.indexOf(event) + 1 };
        }

        if (started == null && events.length > 0) {
            started = Date.now();
        }

        if (started == null ? Date.now() - begin > STARTUP_LIMIT_MS : Date.now() - started > EVENT_LIMIT_MS) {
            assert.fail("El runtime no emitió el evento esperado.");
        }

        await new Promise(resolve => setTimeout(resolve, 25));
    }
}

async function finish(fixture, control, execution) {
    if (!execution.closed) {
        control.terminate();
        await Promise.race([execution.close, new Promise(resolve => setTimeout(resolve, 500))]);
    }

    if (!execution.closed) {
        execution.child.kill();
    }

    control.dispose();
    rmSync(fixture.directory, { recursive: true, force: true });
}

function startControl(fixture, breakpoints) {
    return new ExecutionControlFileSession({
        controlPath: fixture.controlPath,
        logger: { error() {} }
    }).start({ breakpoints });
}

const stoppedAt = event => event.type === "stopped";

// Ejecución real ------------------------------------------------------------------

test("un breakpoint en un archivo incluido se detiene en ese archivo, no en el principal", {
    timeout: TEST_TIMEOUT_MS
}, async () => {
    const fixture = createFixture();
    // Línea 2 existe en los dos archivos: sólo debe detenerse en lib/util.clrs.
    const control = startControl(fixture, [{ id: 7, line: 2, sourceIndex: 0 }]);
    const execution = startRuntime(fixture);

    try {
        const { event: stopped } = await waitForTrace(fixture.tracePath, 0, stoppedAt);

        assert.equal(stopped.reason, "breakpoint");
        assert.deepEqual(stopped.breakpointIds, [7]);
        assert.equal(stopped.location.startLine, 2);
        assert.equal(stopped.location.sourceIndex, 0);
        assert.equal(stopped.state.frames.at(-1).name, "Doble");
        assert.equal(stopped.state.frames.at(-1).location.sourceIndex, 0);

        control.continue();
        assert.equal(await execution.close, 0, execution.stderr);
        assert.match(execution.stdout, /6/u);
        assert.equal(readTrace(fixture.tracePath).filter(stoppedAt).length, 1);
    } finally {
        await finish(fixture, control, execution);
    }
});

test("un breakpoint del principal no se detiene en la misma línea de un incluido", {
    timeout: TEST_TIMEOUT_MS
}, async () => {
    const fixture = createFixture();
    const control = startControl(fixture, [{ id: 3, line: 2 }]);
    const execution = startRuntime(fixture);

    try {
        const { event: stopped } = await waitForTrace(fixture.tracePath, 0, stoppedAt);

        assert.equal(stopped.location.startLine, 2);
        assert.equal(stopped.location.sourceIndex, undefined);
        assert.equal(stopped.state.frames.length, 0);

        control.continue();
        assert.equal(await execution.close, 0, execution.stderr);
        assert.equal(readTrace(fixture.tracePath).filter(stoppedAt).length, 1);
    } finally {
        await finish(fixture, control, execution);
    }
});

test("Step Into entra en la función incluida y Step Out regresa al principal", {
    timeout: TEST_TIMEOUT_MS
}, async () => {
    const fixture = createFixture();
    const control = startControl(fixture, [{ id: 1, line: 3 }]);
    const execution = startRuntime(fixture);

    try {
        let { event, cursor } = await waitForTrace(fixture.tracePath, 0, stoppedAt);

        assert.equal(event.location.startLine, 3);
        assert.equal(event.location.sourceIndex, undefined);

        control.stepIn();
        ({ event, cursor } = await waitForTrace(fixture.tracePath, cursor, stoppedAt));
        assert.equal(event.reason, "step");
        assert.equal(event.location.sourceIndex, 0);
        assert.equal(event.location.startLine, 2);

        control.stepOut();
        ({ event, cursor } = await waitForTrace(fixture.tracePath, cursor, stoppedAt));
        assert.equal(event.location.sourceIndex, undefined);
        assert.equal(event.location.startLine, 4);

        control.continue();
        assert.equal(await execution.close, 0, execution.stderr);
    } finally {
        await finish(fixture, control, execution);
    }
});

test("una condición de breakpoint se evalúa dentro de la función incluida", {
    timeout: TEST_TIMEOUT_MS
}, async () => {
    const fixture = createFixture([
        "incluir \"./lib/util.clrs\"",
        "para i = 1 hasta 4",
        "    escribir Doble(i)",
        ""
    ].join("\n"));
    const compiled = new BreakpointExpressionCompiler().compileBreakpoint({ condition: "x >= 3" });

    assert.equal(compiled.ok, true, compiled.error);

    const control = startControl(fixture, [{ id: 9, line: 2, sourceIndex: 0, ...compiled.value }]);
    const execution = startRuntime(fixture);

    try {
        const { event: stopped } = await waitForTrace(fixture.tracePath, 0, stoppedAt);
        const parameters = Object.fromEntries(
            stopped.state.frames.at(-1).parameters.map(item => [item.name, item.value])
        );

        assert.equal(parameters.x, "3");

        control.continue();
        await waitForTrace(fixture.tracePath, 0, event => event.type === "stopped" && event.state.frames.at(-1).parameters[0].value === "4");
        control.continue();
        assert.equal(await execution.close, 0, execution.stderr);
    } finally {
        await finish(fixture, control, execution);
    }
});

// Runtime y protocolo ------------------------------------------------------------------

test("el depurador de un programa de un solo archivo no cambia", () => {
    assert.equal(
        buildProgramRuntime(undefined, { sources: { names: ["main.clrs"] } }).library,
        buildProgramRuntime(undefined).library
    );
    assert.doesNotMatch(buildProgramRuntime(undefined).library, /breakpoint\.sourceIndex/u);
    assert.match(
        buildProgramRuntime(undefined, { sources: { names: ["lib.clrs", "main.clrs"] } }).library,
        /breakpoint\.sourceIndex === \(location\.sourceIndex \?\? null\)/u
    );
});

test("el protocolo de trazas conserva el archivo de la ubicación", () => {
    assert.deepEqual(normalizeLocation({ startLine: 2, startColumn: 5, sourceIndex: 0 }), {
        startLine: 2, startColumn: 5, endLine: 2, endColumn: 5, sourceIndex: 0
    });
    assert.equal("sourceIndex" in normalizeLocation({ startLine: 2, sourceIndex: -1 }), false);
    assert.equal("sourceIndex" in normalizeLocation({ startLine: 2, sourceIndex: "0" }), false);
    assert.equal("sourceIndex" in normalizeLocation({ startLine: 2 }), false);
});

test("el diagrama cuenta los pasos de otros archivos sin ubicarlos", () => {
    const steps = [
        { index: 0, location: { startLine: 2, startColumn: 1, endLine: 2, endColumn: 9, sourceIndex: 0 } },
        { index: 1, location: { startLine: 3, startColumn: 1, endLine: 3, endColumn: 9 } }
    ];
    const trace = localizeTraceSteps({ traceId: "t1", steps });
    const event = localizeExecutionEvent({ type: "steps", traceId: "t1", steps });
    const single = localizeExecutionEvent({ type: "step", traceId: "t1", step: steps[0] });

    assert.deepEqual(trace.steps.map(step => step.location?.startLine ?? null), [null, 3]);
    assert.equal(event.steps[0].location, null);
    assert.equal(single.step.location, null);
    assert.equal(localizeExecutionEvent({ type: "end", traceId: "t1" }).type, "end");
    assert.doesNotThrow(() => decodeVisualizationMessage("diagram", "host_to_webview", JSON.parse(JSON.stringify(
        createVisualizationMessage("diagram", "host_to_webview", { type: "execution-event", documentVersion: 1, event })
    ))));
});

// Host --------------------------------------------------------------------------------

function memorySources(program = "C:/p/main.clrs") {
    return new CLRSDebugSources(program, {
        resolver: new MemorySourceResolver({
            "C:/p/main.clrs": "incluir \"./lib/util.clrs\"\nescribir Doble(1)",
            "C:/p/lib/util.clrs": LIB
        }, { caseInsensitive: true })
    });
}

test("el host conoce los archivos del programa y su índice en el runtime", () => {
    const sources = memorySources();

    assert.deepEqual(sources.lookup("C:/p/main.clrs"), { sourceIndex: null });
    assert.deepEqual(sources.lookup("c:\\P\\Lib\\UTIL.clrs"), { sourceIndex: 0 });
    assert.equal(sources.lookup("C:/p/otro.clrs"), null);
    assert.equal(sources.lookup(""), null);
    assert.equal(sources.pathOf(0), path.normalize("C:/p/lib/util.clrs"));
    assert.equal(sources.pathOf(null), "C:/p/main.clrs");
    assert.equal(sources.pathOf(9), "C:/p/main.clrs");
});

test("si el programa no se puede leer, se depura como un solo archivo", () => {
    const sources = new CLRSDebugSources("/workspace/nada.clrs", { resolver: new MemorySourceResolver({}) });

    assert.deepEqual(sources.lookup("/workspace/nada.clrs"), { sourceIndex: null });
    assert.equal(sources.lookup("/workspace/otro.clrs"), null);
});

test("el host usa la misma tabla que el JavaScript generado", () => {
    const resolver = new MemorySourceResolver({ "C:/p/main.clrs": MAIN, "C:/p/lib/util.clrs": LIB });
    const runtime = linkProgram({ sourceId: "C:/p/main.clrs", resolver }).runtimeSources;
    const sources = new CLRSDebugSources("C:/p/main.clrs", { resolver });

    runtime.ids.forEach((id, index) => {
        if (id !== runtime.rootId) {
            assert.deepEqual(sources.lookup(id), { sourceIndex: index });
        }
    });
});

function createAdapter({ sources = memorySources(), control = { setBreakpoints() {} } } = {}) {
    const messages = [];
    const adapter = new CLRSDebugAdapter({
        messageEmitter: {
            event: () => ({ dispose() {} }),
            fire: message => messages.push(message),
            dispose() {}
        },
        launchProgram: () => ({ trace: { traceId: "t" }, controlSession: control }),
        executionTraceService: { subscribe: () => ({ dispose() {} }) },
        createDebugSources: () => sources,
        logger: { error() {} }
    });

    adapter.handleMessage({ seq: 1, type: "request", command: "launch", arguments: { program: "C:/p/main.clrs" } });

    return { adapter, messages };
}

function response(messages, command) {
    return messages.filter(message => message.type === "response" && message.command === command).at(-1);
}

test("los breakpoints de un archivo incluido llegan al runtime con su archivo", () => {
    const sent = [];
    const { adapter, messages } = createAdapter({ control: { setBreakpoints: value => sent.push(value) } });

    adapter.handleMessage({
        seq: 2, type: "request", command: "setBreakpoints",
        arguments: { source: { path: "C:/p/main.clrs" }, breakpoints: [{ line: 2 }] }
    });
    adapter.handleMessage({
        seq: 3, type: "request", command: "setBreakpoints",
        arguments: { source: { path: "C:/p/lib/util.clrs" }, breakpoints: [{ line: 2 }, { line: 3, condition: "x > 1" }] }
    });
    adapter.handleMessage({
        seq: 4, type: "request", command: "setBreakpoints",
        arguments: { source: { path: "C:/p/ajeno.clrs" }, breakpoints: [{ line: 1 }] }
    });

    assert.deepEqual(response(messages, "setBreakpoints").body.breakpoints.map(item => [item.verified, item.message]), [
        [false, "El archivo no forma parte del programa iniciado."]
    ]);
    assert.deepEqual(
        adapter.breakpoints.map(item => [item.line, item.sourceIndex ?? null, item.condition != null]),
        [[2, null, false], [2, 0, false], [3, 0, true]]
    );

    // Reemplazar los de un archivo no toca los del otro.
    adapter.handleMessage({
        seq: 5, type: "request", command: "setBreakpoints",
        arguments: { source: { path: "C:/p/lib/util.clrs" }, breakpoints: [] }
    });
    assert.deepEqual(adapter.breakpoints.map(item => item.line), [2]);
});

test("la pila muestra el archivo de cada marco", () => {
    const store = new CLRSDebugStateStore().update({
        frames: [{ name: "Doble", location: { startLine: 2, startColumn: 5, endLine: 2, endColumn: 20, sourceIndex: 0 }, parameters: [], locals: [] }],
        globalLocation: { startLine: 3, startColumn: 1, endLine: 3, endColumn: 24 },
        globals: []
    }, "C:/p/main.clrs", null, memorySources());
    const frames = store.getStackFrames();

    assert.deepEqual(frames.map(frame => [frame.name, frame.source.path, frame.source.name, frame.line]), [
        ["Doble", path.normalize("C:/p/lib/util.clrs"), "util.clrs", 2],
        ["Programa CLRS", "C:/p/main.clrs", "main.clrs", 3]
    ]);
});

test("la salida de un logpoint nombra el archivo donde ocurrió", () => {
    const { adapter, messages } = createAdapter();

    adapter.handleTraceEvent({ type: "output", output: "valor", location: { startLine: 2, startColumn: 5, sourceIndex: 0 } });

    const output = messages.filter(message => message.event === "output").at(-1);

    assert.equal(output.body.source.path, path.normalize("C:/p/lib/util.clrs"));
    assert.equal(output.body.line, 2);
});

// Pruebas CLRS ---------------------------------------------------------------------------

test("una prueba CLRS de un programa con cabecera ejecuta el programa enlazado", { timeout: TEST_TIMEOUT_MS }, async () => {
    const fixture = createFixture([
        "incluir \"./lib/util.clrs\"",
        "Principal()",
        "    escribir Doble(21)"
    ].join("\n"));

    try {
        const executor = new CLRSTestExecutor({
            documentAnalysisService: new DocumentAnalysisService({
                languageDiagnosticsService: new LanguageDiagnosticsService({
                    sourceResolver: new MemorySourceResolver({
                        [fixture.sourcePath]: readFileSync(fixture.sourcePath, "utf8"),
                        [fixture.libPath]: LIB
                    })
                }),
                analyzeCost: () => null
            }),
            javaScriptGenerator: new JavaScriptGenerator(),
            processRunner: new CLRSNodeTestProcessRunner()
        });
        const suite = createCLRSTestSuite({
            id: "suite:incluir",
            name: "Suite con inclusión",
            programPath: fixture.sourcePath,
            cases: [{
                id: "case:doble",
                name: "Doble de 21",
                input: { stdin: "" },
                expectation: { stdout: "42\n" },
                timeoutMs: 30000
            }]
        });
        const result = await executor.execute({
            suite,
            sourceCode: readFileSync(fixture.sourcePath, "utf8"),
            sourceVersion: 1,
            seed: 1
        });

        assert.equal(result.results[0].status, CLRSTestResultStatus.PASSED, JSON.stringify(result.results[0]));
    } finally {
        rmSync(fixture.directory, { recursive: true, force: true });
    }
});
