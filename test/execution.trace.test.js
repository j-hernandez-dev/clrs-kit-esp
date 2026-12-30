import test from "node:test";
import assert from "node:assert/strict";
import {
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync
} from "node:fs";
import os from "node:os";
import path from "node:path";
import {
    spawnSync
} from "node:child_process";

import {
    ExecutionTraceService
} from "../src/runtime/ExecutionTraceService.js";
import { ExecutionStepLimit } from "../src/runtime/ExecutionTraceProtocol.js";
import { declareRuntimeState } from "../src/compiler/runtime/source/RuntimeStateSource.js";
import {
    completeRuntimeTrace,
    configureRuntimeTrace
} from "../src/compiler/runtime/CliTraceConfiguration.js";
import {
    ExecutionTraceFileSession
} from "./reference/adapters/ExecutionTraceFileSession.js";
import {
    createEmptyExecutionTrace,
    describeTraceLimit,
    formatStepCount,
    reduceExecutionTrace
} from "../frontend/src/execution/ExecutionTraceState.js";

// Límite de seguridad para los procesos hijos: solo corta un proceso colgado.
// Con la suite completa en paralelo, arrancar Node puede tardar varios
// segundos, así que no es una medida de rendimiento.
const CHILD_TIMEOUT_MS = 60000;

test("el programa y quien lee su traza usan el mismo límite, y las pruebas, uno menor", () => {
    const limitOf = options => Number(/runtimeTraceLimit_x = (\d+);/u.exec(declareRuntimeState("x", options))[1]);
    const service = new ExecutionTraceService();
    const { traceId, maxSteps } = service.start({ sourcePath: "programa.clrs" });

    assert.deepEqual([limitOf(), limitOf({ isTestProgram: true }), maxSteps],
        [ExecutionStepLimit.PROGRAM, ExecutionStepLimit.TEST, ExecutionStepLimit.PROGRAM]);
    for (let index = 0; index <= maxSteps; index += 1) {
        service.accept(traceId, { type: "location", location: { startLine: 1 + index % 5, startColumn: 1 } });
    }
    const { steps, truncated } = service.getSnapshot();
    assert.deepEqual([steps.length, steps.at(-1).index, truncated], [100_000, 99_999, true]);
});

test("el aviso de una traza limitada dice cuánto se ve y cómo siguió lo demás", () => {
    const describe = trace => describeTraceLimit({ truncated: true, maxSteps: 100_000, ...trace });

    assert.equal(describeTraceLimit({ truncated: false, maxSteps: 100_000, status: "correct" }), null);
    for (const [status, ending] of [["correct", "siguió hasta terminar"], ["running", "sigue ejecutándose"],
        ["error", "siguió y falló más adelante"], ["cancelled", "siguió hasta que se detuvo"]]) {
        assert.equal(describe({ status }), `Se muestran los primeros 100,000 pasos; el programa ${ending}.`);
    }
    assert.equal(describe({ status: "error", isTest: true, maxSteps: 10_000 }),
        "Se muestran los primeros 10,000 pasos; la prueba siguió y falló más adelante.");
    assert.deepEqual([0, 999, 99_445].map(formatStepCount), ["0", "999", "99,445"]);
});

test("la sesión agrega pasos, limita la traza y conserva el estado final", () => {
    const service =
        new ExecutionTraceService({
            maxSteps: 2
        });
    const events = [];
    const emitted = [];
    const subscription =
        service.subscribe(event => {
            events.push(event.type);
            emitted.push(event);
        });
    const trace = service.start({
        sourcePath: "programa.clrs",
        documentVersion: 4,
        debug: true
    });

    service.accept(trace.traceId, {
        type: "location",
        location: location(1)
    });
    service.accept(trace.traceId, {
        type: "location",
        location: location(2)
    });
    service.accept(trace.traceId, {
        type: "stopped",
        reason: "breakpoint",
        breakpointIds: [7],
        text: "Condición satisfecha",
        location: location(2),
        state: {
            frames: [{
                name: "Principal",
                locals: [{
                    name: "dato",
                    value: "1"
                }]
            }]
        }
    });

    const pausedSnapshot =
        service.getSnapshot();

    assert.equal(
        pausedSnapshot.debug.status,
        "paused"
    );
    assert.equal(
        pausedSnapshot.debug
            .location.startLine,
        2
    );
    assert.equal(
        pausedSnapshot.debug
            .state.frames[0]
            .locals[0].value,
        "1"
    );
    assert.deepEqual(
        pausedSnapshot.debug
            .breakpointIds,
        [7]
    );
    assert.equal(
        pausedSnapshot.debug.text,
        "Condición satisfecha"
    );

    service.accept(trace.traceId, {
        type: "output",
        category: "console",
        output: "dato = 1\n",
        location: location(2),
        breakpointId: 7
    });

    const output = emitted.find(
        event => event.type === "output"
    );

    assert.equal(output.output, "dato = 1\n");
    assert.equal(output.breakpointId, 7);
    assert.equal(
        output.location.startLine,
        2
    );

    service.accept(trace.traceId, {
        type: "continued"
    });

    assert.equal(
        service.getSnapshot()
            .debug.status,
        "running"
    );
    service.accept(trace.traceId, {
        type: "location",
        location: location(3)
    });
    service.accept(trace.traceId, {
        type: "end",
        status: "correct"
    });

    const snapshot = service.getSnapshot();

    assert.equal(snapshot.steps.length, 2);
    assert.equal(snapshot.truncated, true);
    assert.equal(snapshot.status, "correct");
    assert.equal(
        snapshot.debug.status,
        "ended"
    );
    assert.deepEqual(
        events,
        [
            "start",
            "step",
            "step",
            "stopped",
            "output",
            "continued",
            "truncated",
            "end"
        ]
    );

    subscription.dispose();
    service.dispose();
});

test("el lector incremental procesa únicamente líneas JSONL completas", () => {
    const memory = {
        exists: false,
        bytes: Buffer.alloc(0)
    };
    const write = (...parts) => {
        memory.bytes = Buffer.concat([memory.bytes, ...parts.map(part => Buffer.from(part))]);
    };
    const accented = Buffer.from("í", "utf8");
    const events = [];
    const positions = [];
    let intervalCallback = null;
    let cleared = false;
    const session =
        new ExecutionTraceFileSession({
            tracePath: "trace.jsonl",
            onEvent: event =>
                events.push(event),
            logger: silentLogger(),
            fileSystem: {
                existsSync() {
                    return memory.exists;
                },
                readFrom(tracePath, position) {
                    assert.equal(tracePath, "trace.jsonl");
                    positions.push(position);
                    return memory.bytes.subarray(position);
                },
                unlinkSync() {
                    memory.exists = false;
                }
            },
            setInterval(callback) {
                intervalCallback = callback;
                return 7;
            },
            clearInterval(id) {
                assert.equal(id, 7);
                cleared = true;
            },
            setTimeout(callback, delay) {
                assert.equal(delay, 1000);
                callback();
            }
        });

    session.start();
    memory.exists = true;
    write('{"type":"test","name":"vac', accented.subarray(0, 1));
    intervalCallback();
    assert.deepEqual(events, []);

    // La letra llega en dos partes, y sólo se lee lo que falta.
    write(accented.subarray(1), 'o"}\n{"type":"end","status":"correct"}\n');
    intervalCallback();

    assert.deepEqual(events, [
        { type: "test", name: "vacío" },
        { type: "end", status: "correct" }
    ]);
    assert.deepEqual(positions, [0, 27]);
    assert.equal(cleared, true);
    assert.equal(memory.exists, false);
});

test("el argumento interno de traza no llega al controlador CLI", () => {
    const environment = {};
    const configuration =
        configureRuntimeTrace(
            [
                "programa.clrs",
                "--trace-file",
                "trace.jsonl",
                "--control-file",
                "control.json"
            ],
            environment
        );

    assert.deepEqual(
        configuration,
        {
            sourceArgs: ["programa.clrs"],
            traceFile: "trace.jsonl",
            controlFile: "control.json"
        }
    );
    assert.equal(
        environment.CLRS_TRACE_FILE,
        "trace.jsonl"
    );
    assert.equal(
        environment.CLRS_CONTROL_FILE,
        "control.json"
    );
});

test("el CLI cierra la traza aunque la compilación falle antes del runtime", () => {
    let source = "";
    const completed = completeRuntimeTrace(
        "trace.jsonl",
        "error",
        {
            existsSync() {
                return source !== "";
            },
            readFileSync() {
                return source;
            },
            appendFileSync(
                fileName,
                addition
            ) {
                assert.equal(
                    fileName,
                    "trace.jsonl"
                );
                source += addition;
            }
        }
    );

    assert.equal(completed, true);
    assert.deepEqual(
        source.trim().split("\n")
            .map(line => JSON.parse(line)),
        [
            { type: "start" },
            {
                type: "end",
                status: "error"
            }
        ]
    );
});

test("el runtime emite una traza real sin alterar su salida", () => {
    const temporaryDirectory =
        mkdtempSync(
            path.join(
                os.tmpdir(),
                "clrs-trace-test-"
            )
        );
    const sourcePath = path.join(
        temporaryDirectory,
        "programa.clrs"
    );
    const tracePath = path.join(
        temporaryDirectory,
        "trace.jsonl"
    );

    try {
        writeFileSync(
            sourcePath,
            "dato = 1\nescribir dato\n",
            "utf8"
        );

        const execution = spawnSync(
            process.execPath,
            [
                path.resolve(
                    "src/compiler/CliEntry.js"
                ),
                sourcePath,
                "--trace-file",
                tracePath
            ],
            {
                encoding: "utf8",
                timeout: CHILD_TIMEOUT_MS
            }
        );
        const events = readFileSync(
            tracePath,
            "utf8"
        ).trim()
            .split("\n")
            .map(line => JSON.parse(line));

        assert.equal(execution.status, 0);
        assert.match(execution.stdout, /1/);
        assert.equal(events[0].type, "start");
        assert.ok(
            events.some(event =>
                event.type === "location" &&
                event.location.startLine === 2
            )
        );
        assert.deepEqual(
            events.at(-1),
            {
                type: "end",
                status: "correct"
            }
        );
    } finally {
        rmSync(
            temporaryDirectory,
            {
                recursive: true,
                force: true
            }
        );
    }
});

test("el runtime anuncia la entrada y la salida de cada función sin cambiar el resultado", () => {
    const temporaryDirectory = mkdtempSync(
        path.join(
            os.tmpdir(),
            "clrs-flow-test-"
        )
    );
    const sourcePath = path.join(
        temporaryDirectory,
        "funciones.clrs"
    );
    const tracePath = path.join(
        temporaryDirectory,
        "trace.jsonl"
    );

    try {
        writeFileSync(
            sourcePath,
            [
                "AUX()",
                "    valor = 1",
                "Principal()",
                "    AUX()",
                "    dato = 0",
                "    si dato == 0",
                "        escribir dato",
                "    mientras dato < 2",
                "        dato = dato + 1",
                "    escribir dato"
            ].join("\n") + "\n",
            "utf8"
        );

        const execution = spawnSync(
            process.execPath,
            [
                path.resolve(
                    "src/compiler/CliEntry.js"
                ),
                sourcePath,
                "--trace-file",
                tracePath
            ],
            {
                encoding: "utf8",
                timeout: CHILD_TIMEOUT_MS
            }
        );
        const events = readFileSync(
            tracePath,
            "utf8"
        ).trim().split("\n")
            .map(line => JSON.parse(line));
        const functionFlow = events
            .filter(event =>
                event.type ===
                    "execution-flow"
            )
            .map(event => ({
                kind: event.flow?.kind,
                functionName:
                    event.flow?.functionName,
                frameId:
                    event.flow?.frameId,
                parentFrameId:
                    event.flow
                        ?.parentFrameId ?? null
            }));

        assert.equal(execution.status, 0);
        assert.match(execution.stdout, /0\s+2/u);
        assert.deepEqual(
            functionFlow,
            [
                {
                    kind: "enter",
                    functionName: "Principal",
                    frameId: 1,
                    parentFrameId: null
                },
                {
                    kind: "enter",
                    functionName: "AUX",
                    frameId: 2,
                    parentFrameId: 1
                },
                {
                    kind: "return",
                    functionName: "AUX",
                    frameId: 2,
                    parentFrameId: 1
                },
                {
                    kind: "return",
                    functionName: "Principal",
                    frameId: 1,
                    parentFrameId: null
                }
            ]
        );
    } finally {
        rmSync(temporaryDirectory, {
            recursive: true,
            force: true
        });
    }
});

test("el estado del webview reconstruye eventos incrementales", () => {
    let state = createEmptyExecutionTrace();

    state = reduceExecutionTrace(
        state,
        {
            type: "execution-event",
            event: {
                type: "start",
                trace: {
                    traceId: "execution-1",
                    status: "running",
                    steps: [],
                    maxSteps: 10
                }
            }
        }
    );

    state = reduceExecutionTrace(
        state,
        {
            type: "execution-event",
            event: {
                type: "step",
                traceId: "execution-1",
                step: {
                    index: 0,
                    location: location(3)
                }
            }
        }
    );
    state = reduceExecutionTrace(
        state,
        {
            type: "execution-event",
            event: {
                type: "end",
                traceId: "execution-1",
                status: "correct"
            }
        }
    );

    assert.equal(state.steps.length, 1);
    assert.equal(
        state.steps[0].location.startLine,
        3
    );
    assert.equal(state.status, "correct");
});

function location(startLine) {
    return {
        startLine,
        startColumn: 1,
        endLine: startLine,
        endColumn: 5
    };
}

function silentLogger() {
    return {
        error() {}
    };
}
