import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { BreakpointExpressionCompiler } from "../extension/debug/BreakpointExpressionCompiler.js";
import { findDebugStatements } from "../src/compiler/runtime/DebugStatements.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { isValidProgram, listVisits, predictStops, readStops, runDebugged } from "./support/DebugContrast.js";
import { createRandom, createValidPrograms, pick, programText } from "./support/RandomPrograms.js";

/**
 * Programas y órdenes al azar contra un modelo aparte de dónde hay que detenerse.
 * Para explorar más: `CLRS_DEBUG_SEED=5000 node --test test/debug.stepping.contrast.test.js`.
 */

const SEED = Number(process.env.CLRS_DEBUG_SEED ?? 1);
const PROGRAMS = Number(process.env.CLRS_DEBUG_COUNT ?? 12);
const COMMANDS = ["stepIn", "stepIn", "stepOver", "stepOver", "stepOut", "continue"];
const HITS = [null, null, null, { operator: "=", value: 2 }, { operator: ">", value: 1 }, { operator: "%", value: 2 }];
const LOG = [{ type: "text", value: "aquí" }];

// Los programas al azar llaman poco: éstos lo hacen dentro de expresiones, de ciclos y de sí mismos.
const CALLS = [
    ["Fib(n)", "    si n < 2", "        retornar n", "    retornar Fib(n - 1) + Fib(n - 2)", "Principal()", "    para i = Fib(2) hasta Fib(3) + 1 paso Fib(1)",
        "        escribir Fib(i)", "    x = [Fib(1), [Fib(2)]]", "    mientras Fib(x[0]) < 1", "        x[0] = 0", "    escribir x"],
    ["Doble(n)", "    retornar n * 2", "total = Doble(1)", "si Doble(total) > 1 y Doble(0) == 0", "    total = Doble(Doble(total))",
        "sino", "    total = 0", "para i = 3 bajahasta 1", "    total = total + Doble(i)", "escribir total"]
].map(lines => lines.join("\n"));

test("avanzar y detenerse coincide con las instrucciones que ejecuta el programa", { timeout: 120000 }, async t => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-avance-"));
    const random = createRandom(SEED);
    const sources = [...CALLS, ...[...createValidPrograms(random, PROGRAMS, isValidProgram)].map(program => programText(program))];
    let stopCount = 0;

    t.after(() => rmSync(directory, { recursive: true, force: true }));

    for (const source of sources) {
        const plain = await runDebugged(directory, source, { isDebugging: false });

        // Un programa largo deja su traza a medias, y no serviría de modelo.
        if (plain == null || plain.some(({ type }) => type === "truncated")) { continue; }

        const visits = listVisits(source, plain);
        const lines = [...new Set(findDebugStatements(parseSource(source).ast).map(({ startLine }) => startLine))];

        await Promise.all(Array.from({ length: 4 }, async () => {
            const session = {
                stopOnEntry: random() < 0.5,
                commands: Array.from({ length: Math.floor(random() * 25) }, () => pick(random, COMMANDS)),
                breakpoints: Array.from({ length: Math.floor(random() * 4) }, (_, index) => ({
                    id: index + 1, line: pick(random, lines), condition: null, hitCondition: pick(random, HITS),
                    logSegments: random() < 0.25 ? LOG : null
                }))
            };
            const expected = predictStops(visits, session);
            const events = await runDebugged(directory, source, session);

            assert.deepEqual(readStops(events ?? []), expected, `${JSON.stringify(session)}\n${source}`);
            stopCount += expected.stops.length;
        }));
    }

    assert.ok(stopCount > 100, `Sólo hubo ${stopCount} paradas.`);
});

test("en un para, la condición de un punto de interrupción ya conoce el valor de cada vuelta", async t => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-vueltas-"));
    const { value } = new BreakpointExpressionCompiler().compileBreakpoint({ condition: "i == 3" });

    t.after(() => rmSync(directory, { recursive: true, force: true }));

    const events = await runDebugged(directory, "para i = 1 hasta 5\n    escribir i", {
        commands: ["continue"], breakpoints: [{ id: 1, line: 1, ...value }]
    });
    const [stop, ...others] = events.filter(({ type }) => type === "stopped");

    assert.deepEqual(stop.state.globals.map(({ name, value: current }) => [name, current]), [["i", "3"]]);
    assert.deepEqual(others, []);
});

test("se sabe de antemano en qué líneas se puede detener un programa", async t => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-lineas-"));

    t.after(() => rmSync(directory, { recursive: true, force: true }));

    for (const source of CALLS) {
        const events = await runDebugged(directory, source, { stopOnEntry: true, commands: Array(200).fill("stepIn") });
        const visited = new Set(readStops(events).stops.map(stop => Number(stop.split(" ")[0])));
        const possible = findDebugStatements(parseSource(source).ast).map(({ startLine }) => startLine);

        assert.deepEqual([...visited].filter(line => !possible.includes(line)), []);
        assert.ok(visited.size >= possible.length - 2, "Casi todas se alcanzan en estos programas.");
    }
});
