import test from "node:test";
import assert from "node:assert/strict";

import {
    ExecutionTraceService
} from "../src/runtime/ExecutionTraceService.js";
import {
    CLRSDebugAdapter
} from "./reference/debug/CLRSDebugAdapter.js";

test("la sesión DAP controla breakpoints, avance y frame fuente", () => {
    const messages = [];
    const traceService =
        new ExecutionTraceService();
    const emitter =
        createMessageEmitter(messages);
    let launchedConfiguration = null;
    let trace = null;
    const controlCommands = [];
    const controlSession = {
        setBreakpoints(lines) {
            controlCommands.push({
                command: "breakpoints",
                lines
            });
        },
        continue() {
            controlCommands.push({
                command: "continue"
            });
        },
        stepIn() {
            controlCommands.push({
                command: "stepIn"
            });
        },
        stepOver() {
            controlCommands.push({
                command: "stepOver"
            });
        },
        stepOut() {
            controlCommands.push({
                command: "stepOut"
            });
        },
        pause() {
            controlCommands.push({
                command: "pause"
            });
        },
        terminate() {
            controlCommands.push({
                command: "terminate"
            });
        }
    };
    const adapter =
        new CLRSDebugAdapter({
            messageEmitter: emitter,
            executionTraceService:
                traceService,
            launchProgram(configuration, owner) {
                launchedConfiguration =
                    configuration;
                trace = traceService.start({
                    sourcePath:
                        configuration.program,
                    documentVersion:
                        configuration
                            .__clrsDocumentVersion
                }, { owner });
                return { controlSession };
            },
            logger: silentLogger()
        });

    adapter.handleMessage(request(
        1,
        "initialize"
    ));
    adapter.handleMessage(request(
        2,
        "launch",
        {
            type: "clrs",
            request: "launch",
            name: "Depurar CLRS",
            program: "/workspace/a.clrs",
            __clrsDocumentVersion: 7
        }
    ));
    adapter.handleMessage(request(
        3,
        "setBreakpoints",
        {
            source: {
                path: "/workspace/a.clrs"
            },
            breakpoints: [{ line: 2 }]
        }
    ));
    adapter.handleMessage(request(
        4,
        "configurationDone"
    ));

    assert.equal(
        launchedConfiguration.program,
        "/workspace/a.clrs"
    );
    assert.equal(
        responseFor(messages, 1)
            .body
            .supportsConfigurationDoneRequest,
        true
    );
    assert.equal(
        responseFor(messages, 1)
            .body
            .supportsTerminateRequest,
        true
    );
    assert.equal(
        responseFor(messages, 1)
            .body
            .supportTerminateDebuggee,
        true
    );
    assert.equal(
        responseFor(messages, 1)
            .body
            .supportsConditionalBreakpoints,
        true
    );
    assert.equal(
        responseFor(messages, 1)
            .body
            .supportsHitConditionalBreakpoints,
        true
    );
    assert.equal(
        responseFor(messages, 1)
            .body
            .supportsLogPoints,
        true
    );
    assert.ok(
        messages.some(message =>
            message.type === "event" &&
            message.event === "initialized"
        )
    );
    assert.equal(
        responseFor(messages, 3)
            .body
            .breakpoints[0]
            .verified,
        true
    );
    assert.deepEqual(
        launchedConfiguration
            .__clrsBreakpoints,
        [{
            id: 1,
            line: 2,
            condition: null,
            hitCondition: null,
            logSegments: null
        }]
    );
    assert.equal(
        responseFor(messages, 4).success,
        true
    );

    traceService.accept(
        trace.traceId,
        {
            type: "location",
            location: debugLocation(2)
        }
    );
    traceService.accept(
        trace.traceId,
        {
            type: "stopped",
            reason: "breakpoint",
            breakpointIds: [1],
            location: debugLocation(2),
            state: {
                globalLocation:
                    debugLocation(1),
                globals: [{
                    name: "base",
                    type: "número",
                    value: "10",
                    children: []
                }],
                frames: [{
                    id: 1,
                    name: "Principal",
                    location:
                        debugLocation(2),
                    parameters: [],
                    locals: [{
                        name: "dato",
                        type: "número",
                        value: "1",
                        children: []
                    }]
                }]
            }
        }
    );
    adapter.handleMessage(request(
        5,
        "stackTrace",
        { threadId: 1 }
    ));
    adapter.handleMessage(request(
        6,
        "scopes",
        {
            frameId:
                responseFor(messages, 5)
                    .body
                    .stackFrames[0].id
        }
    ));
    adapter.handleMessage(request(
        7,
        "variables",
        {
            variablesReference:
                responseFor(messages, 6)
                    .body.scopes[0]
                    .variablesReference
        }
    ));
    adapter.handleMessage(request(
        8,
        "next",
        { threadId: 1 }
    ));
    adapter.stopped = true;
    adapter.handleMessage(request(
        9,
        "stepIn",
        { threadId: 1 }
    ));
    adapter.stopped = true;
    adapter.handleMessage(request(
        10,
        "stepOut",
        { threadId: 1 }
    ));

    assert.ok(
        messages.some(message =>
            message.type === "event" &&
            message.event === "stopped" &&
            message.body.reason ===
                "breakpoint" &&
            message.body
                .hitBreakpointIds?.[0] === 1
        )
    );
    assert.equal(
        responseFor(messages, 5)
            .body
            .stackFrames[0]
            .line,
        2
    );
    assert.deepEqual(
        responseFor(messages, 5)
            .body.stackFrames
            .map(frame => frame.name),
        ["Principal", "Programa CLRS"]
    );
    assert.deepEqual(
        responseFor(messages, 7)
            .body.variables
            .map(variable =>
                [variable.name, variable.value]
            ),
        [["dato", "1"]]
    );
    assert.deepEqual(
        controlCommands,
        [
            { command: "stepOver" },
            { command: "stepIn" },
            { command: "stepOut" }
        ]
    );

    traceService.accept(
        trace.traceId,
        {
            type: "output",
            category: "console",
            output: "dato = 1\n",
            location: debugLocation(2),
            breakpointId: 1
        }
    );

    const logOutput = messages.find(
        message =>
            message.type === "event" &&
            message.event === "output" &&
            message.body.output ===
                "dato = 1\n"
    );

    assert.equal(
        logOutput.body.source.path,
        "/workspace/a.clrs"
    );
    assert.equal(logOutput.body.line, 2);

    traceService.accept(
        trace.traceId,
        {
            type: "end",
            status: "correct"
        }
    );

    assert.ok(
        messages.some(message =>
            message.type === "event" &&
            message.event === "output" &&
            message.body.output.includes(
                "terminó correctamente"
            )
        )
    );
    assert.equal(
        messages.filter(message =>
            message.type === "event" &&
            message.event === "terminated"
        ).length,
        1
    );

    adapter.dispose();
    assert.equal(emitter.disposed, true);
    traceService.dispose();
});

test("valida breakpoints avanzados y conserva IDs entre reconfiguraciones", () => {
    const messages = [];
    const traceService =
        new ExecutionTraceService();
    let launchedConfiguration = null;
    const adapter = new CLRSDebugAdapter({
        messageEmitter:
            createMessageEmitter(messages),
        executionTraceService:
            traceService,
        launchProgram(configuration, owner) {
            launchedConfiguration =
                configuration;
            traceService.start({
                sourcePath:
                    configuration.program,
                documentVersion: 1,
                debug: true
            }, { owner });

            return {
                controlSession: {
                    setBreakpoints() {},
                    continue() {},
                    stepIn() {},
                    stepOver() {},
                    stepOut() {},
                    pause() {},
                    terminate() {}
                }
            };
        },
        logger: silentLogger()
    });

    adapter.handleMessage(request(
        1,
        "initialize"
    ));
    adapter.handleMessage(request(
        2,
        "launch",
        {
            program: "/workspace/a.clrs"
        }
    ));
    adapter.handleMessage(request(
        3,
        "setBreakpoints",
        {
            source: {
                path: "/workspace/a.clrs"
            },
            breakpoints: [{
                line: 2,
                condition: "i > 1",
                hitCondition: ">= 2",
                logMessage: "i = {i}"
            }]
        }
    ));
    adapter.handleMessage(request(
        4,
        "setBreakpoints",
        {
            source: {
                path: "/workspace/a.clrs"
            },
            breakpoints: [{
                line: 4,
                condition: "i >"
            }]
        }
    ));
    adapter.handleMessage(request(
        5,
        "setBreakpoints",
        {
            source: {
                path: "/workspace/a.clrs"
            },
            breakpoints: [
                { line: 3 },
                { line: 2 }
            ]
        }
    ));
    adapter.handleMessage(request(
        6,
        "configurationDone"
    ));

    const firstId =
        responseFor(messages, 3)
            .body.breakpoints[0].id;
    const invalid =
        responseFor(messages, 4)
            .body.breakpoints[0];
    const configured =
        responseFor(messages, 5)
            .body.breakpoints;

    assert.equal(firstId, 1);
    assert.equal(invalid.verified, false);
    assert.match(
        invalid.message,
        /expresión CLRS válida/
    );
    assert.deepEqual(
        configured.map(item => ({
            line: item.line,
            id: item.id
        })),
        [
            { line: 3, id: 3 },
            { line: 2, id: 1 }
        ]
    );
    assert.deepEqual(
        launchedConfiguration
            .__clrsBreakpoints
            .map(item => ({
                id: item.id,
                line: item.line
            })),
        [
            { id: 3, line: 3 },
            { id: 1, line: 2 }
        ]
    );

    adapter.dispose();
    traceService.dispose();
});

test("detener DAP cancela la traza y espera el cierre real del runtime", () => {
    const messages = [];
    const traceService =
        new ExecutionTraceService();
    const controlCommands = [];
    let trace = null;
    const adapter = new CLRSDebugAdapter({
        messageEmitter:
            createMessageEmitter(messages),
        executionTraceService:
            traceService,
        launchProgram(configuration, owner) {
            trace = traceService.start({
                sourcePath:
                    configuration.program,
                documentVersion: 1,
                debug: true
            }, { owner });

            return {
                controlSession: {
                    terminate() {
                        controlCommands.push(
                            "terminate"
                        );
                    }
                }
            };
        },
        logger: silentLogger()
    });

    adapter.handleMessage(request(
        1,
        "launch",
        {
            program: "/workspace/a.clrs"
        }
    ));
    adapter.handleMessage(request(
        2,
        "configurationDone"
    ));
    adapter.handleMessage(request(
        3,
        "disconnect"
    ));

    assert.deepEqual(
        controlCommands,
        ["terminate"]
    );
    assert.equal(
        responseFor(messages, 3).success,
        true
    );
    assert.equal(
        traceService.getSnapshot()
            .cancellationRequested,
        true
    );
    assert.equal(
        traceService.getSnapshot()
            .debug.status,
        "stopping"
    );
    assert.equal(
        messages.filter(message =>
            message.type === "event" &&
            message.event === "terminated"
        ).length,
        0
    );

    traceService.accept(
        trace.traceId,
        {
            type: "location",
            location: debugLocation(8)
        }
    );
    assert.equal(
        traceService.getSnapshot()
            .steps.length,
        0
    );

    traceService.accept(
        trace.traceId,
        {
            type: "end",
            status: "correct"
        }
    );

    assert.equal(
        traceService.getSnapshot().status,
        "cancelled"
    );
    assert.equal(
        messages.filter(message =>
            message.type === "event" &&
            message.event === "terminated"
        ).length,
        1
    );

    adapter.dispose();
    traceService.dispose();
});

function request(seq, command, args) {
    return {
        seq,
        type: "request",
        command,
        ...(args === undefined
            ? {}
            : { arguments: args })
    };
}

function responseFor(messages, requestSeq) {
    return messages.find(message =>
        message.type === "response" &&
        message.request_seq === requestSeq
    );
}

function createMessageEmitter(messages) {
    return {
        disposed: false,
        event() {},
        fire(message) {
            messages.push(message);
        },
        dispose() {
            this.disposed = true;
        }
    };
}

function debugLocation(startLine) {
    return {
        startLine,
        startColumn: 1,
        endLine: startLine,
        endColumn: 5
    };
}

function silentLogger() {
    return {
        log() {},
        error() {}
    };
}
