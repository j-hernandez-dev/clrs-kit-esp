import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { createController, createServices, createSession } from "./support/DiagramHostHarness.js";
import { localizeExecutionEvent, localizeTraceSteps } from "../extension/controllers/DiagramCommandController.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { ProgramCompilationService } from "../src/compiler/services/ProgramCompilationService.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { buildProgramRuntime } from "../src/compiler/runtime/ProgramRuntimeSource.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import {
    createDiagramPlaybackTrace,
    findDiagramExecutionNode,
    INCLUDED_FILE_STEP,
    projectDiagramExecutionEdges
} from "../src/diagram/execution/DiagramExecutionProjection.js";
import { focusDiagram } from "../frontend/src/navigation/DiagramNavigation.js";
import {
    createEmptyExecutionTrace,
    describeExecutionStep,
    reduceExecutionTrace
} from "../frontend/src/execution/ExecutionTraceState.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";
import {
    CLRSNodeTestProcessRunner,
    CLRSTestExecutor,
    CLRSTestResultStatus,
    createCLRSTestSuite
} from "../src/testing/index.js";

/**
 * Bloque 12 de `incluir`: la reproducción cuenta los pasos de los archivos
 * incluidos sin perder de vista la llamada, y la cobertura mide sólo el
 * archivo que se prueba.
 */

const PROCESS_TIMEOUT_MS = 60000;

function lines(...source) {
    return source.join("\n");
}

/** Ejecuta un programa real y devuelve los eventos de su traza. */
async function runLinked(files) {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-playback-"));

    try {
        for (const [name, text] of Object.entries(files)) {
            const target = path.join(directory, name);
            mkdirSync(path.dirname(target), { recursive: true });
            writeFileSync(target, text, "utf8");
        }

        const sourcePath = path.join(directory, "main.clrs");
        const artifact = await new ProgramCompilationService()
            .compileSource(files["main.clrs"], sourcePath);
        const programPath = path.join(directory, "programa.mjs");
        const tracePath = path.join(directory, "traza.jsonl");
        writeFileSync(programPath, artifact.generatedCode, "utf8");

        const run = spawnSync(process.execPath, [programPath], {
            encoding: "utf8",
            timeout: PROCESS_TIMEOUT_MS,
            env: { ...process.env, CLRS_TRACE_FILE: tracePath }
        });
        const trace = existsSync(tracePath) ? readFileSync(tracePath, "utf8") : "";

        return {
            directory,
            stdout: run.stdout,
            trace,
            events: trace.split("\n").filter(Boolean).map(line => JSON.parse(line))
        };
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

const wire = message => decodeVisualizationMessage("diagram", "host_to_webview", JSON.parse(JSON.stringify(
    createVisualizationMessage("diagram", "host_to_webview", message)
)));

/** La vista recibe los eventos en vivo y, al abrirse después, la traza entera. */
function receive(events) {
    const service = new ExecutionTraceService();
    let live = createEmptyExecutionTrace();
    service.subscribe(event => {
        const message = { type: "execution-event", documentVersion: 1, event: localizeExecutionEvent(event) };
        wire(message);
        live = reduceExecutionTrace(live, JSON.parse(JSON.stringify(message)));
    });
    const { traceId } = service.start({ sourcePath: "C:/p/main.clrs", documentVersion: 1 });
    events.forEach(event => service.accept(traceId, event));

    const snapshot = { type: "execution-trace", documentVersion: 1, trace: localizeTraceSteps(service.getSnapshot()) };
    wire(snapshot);
    const opened = reduceExecutionTrace(createEmptyExecutionTrace(), JSON.parse(JSON.stringify(snapshot)));

    assert.deepEqual(live, opened);
    return opened;
}

function play(model, trace) {
    const playback = createDiagramPlaybackTrace(model, trace);
    const nodes = playback.steps.map(step => findDiagramExecutionNode(model, step));

    return {
        playback,
        rows: playback.steps.map((step, index) => [
            projectDiagramExecutionEdges(model, playback.steps, nodes, index).activeNode?.label ?? null,
            describeExecutionStep(step, nodes[index])
        ]),
        live: projectDiagramExecutionEdges(
            model, playback.steps, nodes, playback.steps.length - 1, playback.presentationState
        )
    };
}

const diagramOf = source => build(parseSource(source).ast);
const IN_UTIL = "Ejecutando util.clrs";

// Reproducción ----------------------------------------------------------------------------

test("la llamada sigue resaltada mientras se ejecuta la función incluida", { timeout: 120000 }, async () => {
    const main = lines(
        "incluir \"./lib/util.clrs\"",
        "Principal()",
        "    dato = Doble(2)",
        "    si Doble(dato) > 3",
        "        escribir Local(dato)",
        "    escribir dato",
        "Local(a)",
        "    retornar Doble(a) + 1"
    );
    const { stdout, trace, events, directory } = await runLinked({
        "main.clrs": main,
        "lib/util.clrs": lines(
            "marca = 1",
            "Doble(a)",
            "    retornar Sumar(a, a)",
            "Sumar(a, b)",
            "    retornar a + b"
        )
    });

    assert.equal(stdout.replaceAll("\r", ""), "9\n4\n");
    assert.deepEqual(events[0], { type: "start", sourceNames: ["lib/util.clrs", "main.clrs"] });
    // La traza nombra los archivos sin su ruta absoluta.
    assert.equal(trace.includes(path.basename(directory)), false);

    const { rows, playback } = play(diagramOf(main), receive(events));
    const inUtil = label => Array.from({ length: 4 }, () => [label, IN_UTIL]);

    assert.deepEqual(rows, [
        ["Inicio", "Iniciando el programa"],
        // Código global del archivo incluido: sólo el mensaje.
        [null, IN_UTIL],
        ["Principal()", "Llamando a Principal()"],
        ["Principal()", "Entrando a Principal"],
        ["dato = Doble(2)", "Asignando dato = Doble(2)"],
        ...inUtil("dato = Doble(2)"),
        ["Doble(dato) > 3", "Evaluando si Doble(dato) > 3"],
        ...inUtil("Doble(dato) > 3"),
        ["Salida Local(dato)", "Escribiendo Local(dato)"],
        ["Local(a)", "Entrando a Local"],
        ["Retornar Doble(a) + 1", "Retornando Doble(a) + 1 desde Local"],
        ...inUtil("Retornar Doble(a) + 1"),
        ["Salida dato", "Escribiendo dato"],
        ["Fin", "Saliendo de Principal"],
        ["Fin", "Finalizando el programa"]
    ]);
    assert.deepEqual(playback.steps.map(step => step.index), playback.steps.map((_, index) => index));
    assert.equal(playback.steps[1].sourceName, "lib/util.clrs");
});

test("cada vuelta de un ciclo y cada nivel de recursión vuelven a su llamada", { timeout: 120000 }, async () => {
    const main = lines(
        "incluir \"./util.clrs\"",
        "para i = 1 hasta 2",
        "    escribir Suma(i)",
        "escribir \"listo\""
    );
    const { stdout, events } = await runLinked({
        "main.clrs": main,
        "util.clrs": lines(
            "Suma(n)",
            "    si n == 0",
            "        retornar 0",
            "    retornar n + Suma(n - 1)"
        )
    });

    assert.equal(stdout.replaceAll("\r", ""), "1\n3\nlisto\n");

    const { rows, playback } = play(diagramOf(main), receive(events));
    const included = rows.filter(([, text]) => text === IN_UTIL);
    const last = rows.findIndex(([label]) => label === "Salida \"listo\"");

    // Suma(1) hace dos llamadas y Suma(2), tres: entrada, condición y retorno.
    assert.equal(included.length, 2 * 3 + 3 * 3);
    assert.deepEqual([...new Set(included.map(([label]) => label))], ["Salida Suma(i)"]);
    assert.ok(last > 0);
    // La salida del ciclo conserva su recorrido: los pasos ajenos no lo cortan.
    assert.equal(playback.steps[last].presentation.incomingTransition.kind, "model-path");
    assert.equal(rows.at(-1)[1], "Finalizando el programa");
});

test("un programa de un solo archivo conserva su traza y su reproducción", () => {
    const single = buildProgramRuntime(undefined, { sources: { names: ["main.clrs"] } }).library;
    const linked = buildProgramRuntime(undefined, { sources: { names: ["util.clrs", "main.clrs"] } }).library;

    assert.equal(single, buildProgramRuntime(undefined).library);
    assert.doesNotMatch(single, /sourceNames/u);
    assert.match(linked, /type: "start", sourceNames: \["util\.clrs","main\.clrs"\]/u);

    const { playback } = play(diagramOf("dato = 1\nescribir dato"), receive([
        { type: "start" },
        { type: "location", location: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 8 } },
        { type: "location", location: { startLine: 2, startColumn: 1, endLine: 2, endColumn: 13 } },
        { type: "end", status: "correct" }
    ]));

    assert.equal(playback.steps.some(step =>
        "sourceName" in step || step.presentation.kind === INCLUDED_FILE_STEP), false);
});

// Trazas construidas a mano: contextos, esperas y filtros ----------------------------------

const at = (startLine, sourceIndex = null) => ({
    startLine, startColumn: 1, endLine: startLine, endColumn: 9,
    ...(sourceIndex == null ? {} : { sourceIndex })
});
const NAMES = { type: "start", sourceNames: ["lib/util.clrs", "main.clrs"] };
const statement = location => ({ type: "location", location });
const flow = (kind, location, extra) => ({
    type: "execution-flow", location, flow: { kind, contextId: 1, ...extra }
});

test("el código global de un archivo incluido no resalta nada, ni cuando llama a funciones", () => {
    const model = diagramOf("incluir \"./lib/util.clrs\"\ndato = 1\nescribir dato");
    const { rows } = play(model, receive([
        NAMES,
        statement(at(1, 0)),
        flow("enter", at(5, 0), { functionName: "Preparar", frameId: 1 }),
        statement(at(6, 0)),
        flow("enter", at(8, 0), { functionName: "Otra", frameId: 2, parentFrameId: 1 }),
        flow("return", at(5, 0), { functionName: "Otra", frameId: 2, parentFrameId: 1 }),
        flow("return", at(5, 0), { functionName: "Preparar", frameId: 1 }),
        statement(at(2, 0)),
        statement(at(2)),
        flow("enter", at(5, 0), { functionName: "Preparar", frameId: 3 })
    ]));

    assert.deepEqual(rows, [
        ["Inicio", "Iniciando el programa"],
        [null, IN_UTIL], [null, IN_UTIL], [null, IN_UTIL], [null, IN_UTIL], [null, IN_UTIL],
        ["dato = 1", "Asignando dato = 1"],
        ["dato = 1", IN_UTIL]
    ]);
});

test("una espera o una pausa dentro de un archivo incluido señala la llamada", () => {
    const model = diagramOf("incluir \"./lib/util.clrs\"\ndato = Pedir()\nescribir dato");
    // Un programa con ventanas indica el contexto de cada instrucción.
    const opening = [
        NAMES,
        { ...statement(at(2)), flow: { kind: "statement", contextId: 1 } },
        flow("enter", at(4, 0), { functionName: "Pedir", frameId: 1 })
    ];
    const waiting = play(model, receive([
        ...opening, flow("wait", at(5, 0), { reason: "dialog", functionName: "AbrirArchivo", frameId: 1 })
    ]));

    assert.equal(waiting.live.activeNode.label, "dato = Pedir()");
    assert.equal(describeExecutionStep(waiting.playback.presentationState), "Esperando un cuadro de diálogo: AbrirArchivo");
    assert.equal(play(model, receive([
        ...opening, flow("paused", at(5, 0), { frameId: 1 })
    ])).live.activeNode.label, "dato = Pedir()");

    // Un evento que atiende una función incluida no tiene quien la llame aquí:
    // no debe quedar señalado el último nodo de otro contexto.
    const handler = play(model, receive([
        ...opening,
        flow("return", at(2), { functionName: "Pedir", frameId: 1 }),
        flow("enter", at(9, 0), { functionName: "AlPulsar", frameId: 2, contextId: 2 }),
        flow("wait", at(10, 0), { reason: "dialog", functionName: "AbrirArchivo", frameId: 2, contextId: 2 })
    ]));

    assert.equal(handler.live.activeNode, null);
    assert.deepEqual(handler.rows.at(-1), [null, IN_UTIL]);

    // Mientras espera, se atiende otro evento con una función de este archivo.
    const local = { startLine: 4, startColumn: 1, endLine: 5, endColumn: 13 };
    const restored = play(diagramOf(lines(
        "incluir \"./lib/util.clrs\"",
        "dato = Pedir()",
        "escribir dato",
        "AlCerrar()",
        "    escribir 1"
    )), receive([
        ...opening,
        flow("return", at(2), { functionName: "Pedir", frameId: 1 }),
        flow("enter", at(9, 0), { functionName: "AlPulsar", frameId: 2, contextId: 2 }),
        flow("wait", at(10, 0), { reason: "dialog", functionName: "AbrirArchivo", frameId: 2, contextId: 2 }),
        flow("enter", local, { functionName: "AlCerrar", frameId: 3, contextId: 3 }),
        flow("return", local, { functionName: "AlCerrar", frameId: 3, contextId: 3 }),
        flow("wait", at(10, 0), { reason: "dialog", functionName: "AbrirArchivo", frameId: 2, contextId: 2 })
    ]));

    assert.equal(restored.rows.at(-1)[1], "Entrando a AlCerrar");
    assert.equal(restored.live.activeNode, null);
});

test("una función de este archivo llamada desde el incluido se reproduce en su propio nodo", () => {
    const model = diagramOf(lines(
        "incluir \"./lib/util.clrs\"",
        "escribir Recorrer(1)",
        "AlVisitar(x)",
        "    escribir x"
    ));
    const { rows } = play(model, receive([
        NAMES,
        statement(at(2)),
        flow("enter", at(1, 0), { functionName: "Recorrer", frameId: 1 }),
        flow("enter", { startLine: 3, startColumn: 1, endLine: 4, endColumn: 15 },
            { functionName: "AlVisitar", frameId: 2, parentFrameId: 1 }),
        statement({ startLine: 4, startColumn: 5, endLine: 4, endColumn: 15 }),
        flow("return", at(1, 0), { functionName: "AlVisitar", frameId: 2, parentFrameId: 1 }),
        statement(at(2, 0))
    ]));

    assert.deepEqual(rows.slice(1), [
        ["Salida Recorrer(1)", "Escribiendo Recorrer(1)"],
        ["Salida Recorrer(1)", IN_UTIL],
        ["AlVisitar(x)", "Entrando a AlVisitar"],
        ["Salida x", "Escribiendo x"],
        ["Fin", "Saliendo de AlVisitar"],
        ["Salida Recorrer(1)", IN_UTIL]
    ]);
});

test("al filtrar una función sólo se cuentan los pasos ajenos que ella provoca", () => {
    const model = diagramOf(lines(
        "incluir \"./lib/util.clrs\"",
        "dato = Doble(1)",
        "escribir Local(dato)",
        "Local(a)",
        "    retornar Doble(a)"
    ));
    const trace = receive([
        NAMES,
        statement(at(1, 0)),
        statement(at(2)),
        flow("enter", at(3, 0), { functionName: "Doble", frameId: 1 }),
        flow("return", at(2), { functionName: "Doble", frameId: 1 }),
        statement(at(3)),
        flow("enter", { startLine: 4, startColumn: 1, endLine: 5, endColumn: 22 }, { functionName: "Local", frameId: 2 }),
        statement({ startLine: 5, startColumn: 5, endLine: 5, endColumn: 22 }),
        flow("enter", at(3, 0), { functionName: "Doble", frameId: 3, parentFrameId: 2 })
    ]);
    const scope = model.subgraphs.find(graph => graph.title === "Local").id;

    assert.equal(play(model, trace).rows.filter(([, text]) => text === IN_UTIL).length, 3);
    assert.deepEqual(play(focusDiagram(model, scope), trace).rows, [
        ["Local(a)", "Entrando a Local"],
        ["Retornar Doble(a)", "Retornando Doble(a)"],
        ["Retornar Doble(a)", IN_UTIL]
    ]);
});

test("un error dentro de un archivo incluido deja señalada la llamada", () => {
    const { rows, live } = play(diagramOf("incluir \"./lib/util.clrs\"\nescribir Raiz(1)"), receive([
        NAMES,
        statement(at(2)),
        flow("enter", at(1, 0), { functionName: "Raiz", frameId: 1 }),
        statement(at(2, 0)),
        { type: "end", status: "error" }
    ]));

    assert.equal(live.activeNode.label, "Salida Raiz(1)");
    assert.deepEqual(rows.at(-1), ["Salida Raiz(1)", IN_UTIL]);
});

// Host y protocolo ------------------------------------------------------------------------

test("el panel recibe el nombre del archivo de cada paso y nunca su ubicación", () => {
    const service = new ExecutionTraceService();
    const services = createServices({
        "C:/p/lib/util.clrs": "Doble(a)\n    retornar a * 2",
        "C:/p/main.clrs": "incluir \"./lib/util.clrs\"\nescribir Doble(1)"
    });
    const session = createSession("C:/p/main.clrs", services.files["C:/p/main.clrs"]);
    const { controller, panel, last } = createController(session, services, {
        controller: { executionTraceService: service }
    });
    const { traceId } = service.start({ sourcePath: "C:/p/main.clrs", documentVersion: session.version });

    [NAMES, statement(at(2)), flow("enter", at(1, 0), { functionName: "Doble", frameId: 1 })]
        .forEach(event => service.accept(traceId, event));
    controller.panel = panel;
    controller.document = session;
    controller.postExecutionTrace(panel, session);

    const [own, foreign] = last("execution-trace").trace.steps;

    assert.equal(own.location.startLine, 2);
    assert.equal("sourceName" in own, false);
    assert.equal(foreign.location, null);
    assert.equal(foreign.sourceName, "lib/util.clrs");
    assert.equal("sourceNames" in last("execution-trace").trace, false);
});

test("un paso ajeno sin nombre sigue siendo ajeno, y el protocolo rechaza un nombre inválido", () => {
    const { rows } = play(diagramOf("incluir \"./lib/util.clrs\"\nescribir 1"), receive([
        { type: "start", sourceNames: "util.clrs" },
        statement(at(2, 0))
    ]));

    assert.deepEqual(rows.at(-1), [null, "Ejecutando un archivo incluido"]);

    for (const sourceName of [7, "", null]) {
        assert.throws(() => wire({
            type: "execution-event",
            documentVersion: 1,
            event: { type: "step", traceId: "t", step: { index: 0, location: null, sourceName } }
        }));
    }
});

// Cobertura -------------------------------------------------------------------------------

const COVERED_MAIN = lines(
    "incluir \"./util.clrs\"",
    "dato = 1",
    "Local(a)",
    "    retornar a",
    "escribir Triple(dato)"
);
// Las líneas 2 a 4 ocupan las mismas posiciones que las de main.clrs.
const COVERED_UTIL = lines(
    "",
    "base = 3",
    "Ajena(a)",
    "    retornar a",
    "Triple(a)",
    "    si a > 0",
    "        retornar a * base",
    "    retornar 0"
);

test("el catálogo y los puntos emitidos son sólo del archivo principal", () => {
    const analysis = new LanguageDiagnosticsService({
        sourceResolver: new MemorySourceResolver({ "C:/p/main.clrs": COVERED_MAIN, "C:/p/util.clrs": COVERED_UTIL })
    }).analyze(COVERED_MAIN, { sourcePath: "C:/p/main.clrs" });
    const generation = new JavaScriptGenerator().generate(analysis.linked.ast, {
        sources: analysis.linked.runtimeSources,
        semanticModel: analysis.semanticModel
    });
    const catalog = generation.coveragePoints.map(point => point.pointId).sort();
    const emitted = [...generation.userCode.matchAll(/"pointId":"([^"]+)"/gu)].map(match => match[1]).sort();

    assert.equal(catalog.length, 4);
    assert.deepEqual(emitted, catalog);
    assert.deepEqual(generation.coveragePoints.filter(point => point.name).map(point => point.name), ["Local"]);
});

test("la cobertura de una prueba no suma lo que ejecutan los archivos incluidos", { timeout: 120000 }, async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-coverage-linked-"));

    try {
        const programPath = path.join(directory, "main.clrs");
        const utilPath = path.join(directory, "util.clrs");
        writeFileSync(programPath, COVERED_MAIN, "utf8");
        writeFileSync(utilPath, COVERED_UTIL, "utf8");

        const execution = await new CLRSTestExecutor({
            documentAnalysisService: new DocumentAnalysisService({
                languageDiagnosticsService: new LanguageDiagnosticsService({
                    sourceResolver: new MemorySourceResolver({ [programPath]: COVERED_MAIN, [utilPath]: COVERED_UTIL })
                }),
                analyzeCost: () => null
            }),
            javaScriptGenerator: new JavaScriptGenerator(),
            processRunner: new CLRSNodeTestProcessRunner()
        }).execute({
            suite: createCLRSTestSuite({
                id: "suite:cobertura",
                name: "Cobertura con inclusión",
                programPath,
                cases: [{
                    id: "case:triple",
                    name: "Triple de 1",
                    input: { stdin: "" },
                    expectation: { stdout: "3\n" },
                    timeoutMs: PROCESS_TIMEOUT_MS
                }]
            }),
            sourceCode: COVERED_MAIN,
            sourceVersion: 1,
            seed: 1
        });

        assert.equal(execution.results[0].status, CLRSTestResultStatus.PASSED, JSON.stringify(execution.results[0]));

        const hits = Object.fromEntries(execution.coverage.points.map(point => [
            `${point.kind}:${point.location.startLine}`, point.hitCount
        ]));

        // `dato = 1` se ejecuta una vez, aunque `base = 3` esté en la misma
        // línea de util.clrs; y Local no se llama, aunque Ajena la imite.
        assert.deepEqual(hits, { "statement:2": 1, "function:3": 0, "statement:4": 0, "statement:5": 1 });
        assert.equal(execution.coverage.complete, true);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
