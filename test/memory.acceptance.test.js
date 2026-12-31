import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { localizeTraceSteps } from "../extension/controllers/DiagramExecutionFeed.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";
import { MemoryFunctionName, MemoryTypeName } from "../src/standard-library/LibraryNames.js";
import { collectTestCoverage } from "../src/testing/TestCoverage.js";
import { analyzeSource, withoutCodes } from "./support/ComplexityConclusions.js";
import { readDiagram } from "./support/DiagramReading.js";
import { main, MEM } from "./support/MemoryPrograms.js";
import { analyzeCosts } from "./support/ProgramCosts.js";
import { followProgram, runProgram, runTests } from "./support/SdkPrograms.js";

/**
 * Aceptación de `clrs.lib.mem`: programas completos, como los que se escriben con el libro delante, que pasan por todo el
 * kit. Lo que hace cada pieza por separado está en `memory.*.test.js`.
 */

const read = file => readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const INCLUDED = { "/p/inventario.clrs": read("memory/inventario/inventario.clrs") };
const PROGRAMS = JSON.parse(read("memory-corpus.v1.json")).programs
    .map(({ id, main = `${id}.clrs`, ...program }) => ({ id, ...program, source: read(`memory/${main}`) }));
/** Los de un solo archivo, que son los que admiten los apoyos del diagrama y del depurador. */
const ALONE = PROGRAMS.filter(({ source }) => !source.includes("incluir \"./"));

test("los ejemplos usan entre todos las 27 funciones y los 11 tipos", () => {
    const used = new Set([...PROGRAMS.map(({ source }) => source), ...Object.values(INCLUDED)].join("\n").match(/\w+/gu));

    assert.deepEqual([...Object.values(MemoryFunctionName), ...Object.values(MemoryTypeName)].filter(name => !used.has(name)), []);
});

test("cada uno escribe lo que debe y no deja nada sin liberar", async () => {
    const results = await Promise.all(PROGRAMS.map(({ source }) => runProgram(source, { files: INCLUDED })));

    results.forEach((result, index) => {
        const { id, output } = PROGRAMS[index];

        assert.deepEqual(result, { status: 0, output, errors: [] }, id);
    });
});

test("el diagrama reproduce cada programa sin saltos", async () => {
    await Promise.all(ALONE.map(async ({ id, source }) => {
        const traces = new ExecutionTraceService();
        const traceId = traces.start({ sourcePath: "/p/main.clrs", documentVersion: 1 });

        (await followProgram(source)).forEach(event => traces.accept(traceId, event));

        const model = readDiagram(source);
        const { steps, status } = createDiagramPlaybackTrace(model, localizeTraceSteps(traces.getSnapshot()));
        const figures = steps.map(step => findDiagramExecutionNode(model, step));
        const jumps = steps.filter(({ presentation: { kind, incomingTransition } }, index) => index > 0 && incomingTransition.edgeIds.length === 0 &&
            figures[index] !== figures[index - 1] && !/entry|return|exit|call/u.test(kind));

        assert.deepEqual([status, figures.includes(null) || figures.includes(undefined), jumps], ["correct", false, []], id);
    }));
});

test("se sabe lo que cuesta cada función que no depende de cuántos nodos hay, y de las demás se dice por qué", () => {
    for (const { id, source, complexity = {} } of ALONE) {
        const concluded = Object.fromEntries(Object.entries(analyzeSource(source)).map(([name, { text }]) => [name, withoutCodes(text)]));

        assert.deepEqual(Object.fromEntries(Object.keys(complexity).map(name => [name, concluded[name]])), complexity, id);

        for (const { name, worst } of complexityReportBuilder.build(analyzeCosts(source)).functions) {
            assert.ok(concluded[name] !== "?" || worst.reasons.some(({ message }) => message.length > 0), `${id}: ${name}`);
        }
    }
});

test("los programas de las instrucciones de Copilot funcionan, y los errores que citan son los reales", async () => {
    const instructions = readFileSync(new URL("../copilot/clrs.instructions.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const [, guide] = /\n## Biblioteca de memoria\n([^]*?)\n## /u.exec(instructions);
    const examples = [...guide.matchAll(/```clrs\n([^]*?)\n```/gu)].map(([, source]) => `${source}\n`);

    assert.deepEqual((await Promise.all(examples.map(source => runProgram(source)))).map(({ output, errors }) => [output, errors]), [[["9"], []], [["3 2"], []], [["12"], []]]);

    // Cada cita, con un programa que da ese error.
    const quoted = [...guide.matchAll(/^- «(?:… )?([^«»]+)…»/gmu)].map(([, text]) => text);
    const failures = await Promise.all([
        ["x = Reservar(Nodo)", "Liberar(x)", "escribir x.clave"], ["x = ReservarConPropiedad(Nodo)", "z = x"],
        ["x = ReservarConPropiedad(Nodo)", "p = Prestar(x)", "x.clave = 1"], ["x = ReservarEnCero(Nodo)", "escribir x.siguiente.clave"],
        ["x = Reservar(Nodo)", "escribir x.clave"], ["x = Reservar(Nodo)"]
    ].map(lines => runProgram(`${MEM}Nodo\n    clave: Entero32\n    siguiente: Puntero\n${main(...lines)}`)));

    assert.deepEqual(quoted.filter((text, index) => !failures[index]?.errors.join("\n").includes(text)), []);
    assert.equal(quoted.length, failures.length);
});

test("las pruebas del inventario pasan y ejecutan todos sus métodos", async () => {
    const { results, points } = await runTests(read("memory/inventario/inventario.prueba.clrs"), {
        files: { "inventario.clrs": INCLUDED["/p/inventario.clrs"] }, measuresCoverage: true
    });
    const [[, { summary }]] = collectTestCoverage(points, results.map(({ coverage }) => coverage));

    assert.deepEqual(results.map(({ status }) => status), Array(5).fill("passed"));
    assert.deepEqual([summary.coveredFunctions, summary.totalFunctions], [5, 5]);
});
