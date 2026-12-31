import assert from "node:assert/strict";
import test from "node:test";

import {
    createEmptyExecutionTrace, describeTraceLimit, formatStepCount, reduceExecutionTrace
} from "../frontend/src/execution/ExecutionTraceState.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";

/** Los pasos de un programa, desde que los cuenta el SDK hasta que los recibe la vista. */

const at = startLine => ({ startLine, startColumn: 1, endLine: startLine, endColumn: 8 });

test("se guardan los pasos del último programa, y cada aviso dice de cuál es", () => {
    const service = new ExecutionTraceService(), told = [];
    const subscription = service.subscribe(event => told.push(event));
    const first = service.start({ sourcePath: "uno.clrs", documentVersion: 1 });
    const second = service.start({ sourcePath: "dos.clrs", documentVersion: 4 });

    service.accept(second, { type: "start", sourceNames: ["dos.clrs", "lib/util.clrs"] });
    service.accept(second, { type: "location", location: at(2) });
    // El programa anterior ya no cuenta.
    service.accept(first, { type: "location", location: at(1) });
    service.accept(second, {
        type: "execution-flow", location: { ...at(1), sourceIndex: 1 }, flow: { kind: "enter", contextId: 1, frameId: 1, functionName: "Doble", reason: undefined }
    });
    service.accept(second, { type: "truncated" });
    service.accept(second, { type: "end", status: "correct" });
    service.accept(second, { type: "location", location: at(3) });

    assert.deepEqual(service.getSnapshot(), {
        traceId: second, sourcePath: "dos.clrs", documentVersion: 4, status: "correct", truncated: true, maxSteps: 100_000, steps: [
            { index: 0, location: at(2) },
            {
                index: 1, location: { ...at(1), sourceIndex: 1 }, sourceName: "lib/util.clrs",
                flow: { kind: "enter", contextId: 1, frameId: 1, functionName: "Doble" }
            }
        ]
    });
    assert.deepEqual(told.map(({ type }) => type), ["start", "start", "step", "step", "truncated", "end"]);
    assert.ok(told.slice(2).every(event => event.traceId === second && event.sourcePath === "dos.clrs" && event.documentVersion === 4));

    subscription.dispose();
    service.start({ sourcePath: "tres.clrs" });
    assert.equal(told.length, 6);
    service.dispose();
    assert.equal(service.getSnapshot(), null);
});

test("una prueba llega entera, con sus pasos, a quien guarda los resultados", () => {
    const service = new ExecutionTraceService(), told = [];
    const traceId = service.start({ sourcePath: "a.prueba.clrs", documentVersion: 2 });
    const result = { name: "ProbarUno", status: "passed" };

    service.subscribe(event => told.push(event));
    service.accept(traceId, { type: "test", result });
    assert.deepEqual(told, [{ type: "test", traceId, sourcePath: "a.prueba.clrs", documentVersion: 2, result }]);
    assert.deepEqual(service.getSnapshot().steps, []);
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
                    location: at(3)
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
