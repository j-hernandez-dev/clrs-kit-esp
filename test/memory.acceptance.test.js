import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after } from "node:test";

import { localizeTraceSteps } from "../extension/controllers/DiagramExecutionFeed.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemoryDiagnosticsService } from "../src/language/diagnostics/MemoryDiagnosticsService.js";
import { SemanticCallDiagnosticsService } from "../src/language/diagnostics/SemanticCallDiagnosticsService.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { tokenizeSource } from "../src/language/LanguageFrontend.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { ExecutionTraceService } from "../src/runtime/ExecutionTraceService.js";
import { getSemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { MemoryFunctionName, MemoryTypeName } from "../src/standard-library/LibraryNames.js";
import { collectTestCoverage, TestExecutor, TestSessionProcess } from "../src/testing/index.js";
import { analyzeSource, withoutCodes } from "./support/ComplexityConclusions.js";
import { listVisits, predictStops, readStops, runDebugged } from "./support/DebugContrast.js";
import { readDiagram } from "./support/DiagramReading.js";
import { MAIN, main, MEM, run } from "./support/MemoryPrograms.js";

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
const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-mem-acceptance-"));

after(() => rmSync(directory, { recursive: true, force: true }));

function analyzeInEditor(source, uri = `file://${MAIN}`) {
    const languageDiagnosticsService = new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(INCLUDED) });

    return new DocumentAnalysisService({ languageDiagnosticsService, analyzeCost: () => null }).analyzeDocument({
        uri: { toString: () => uri, scheme: "file", fsPath: MAIN, path: MAIN }, version: 1, languageId: "clrs-es", getText: () => source, fileName: MAIN
    });
}

test("los ejemplos usan entre todos las 27 funciones y los 11 tipos", () => {
    const used = new Set([...PROGRAMS.map(({ source }) => source), ...Object.values(INCLUDED)]
        .flatMap(source => tokenizeSource(source).map(({ image }) => image)));

    assert.deepEqual([...Object.values(MemoryFunctionName), ...Object.values(MemoryTypeName)].filter(name => !used.has(name)), []);
});

test("cada uno escribe lo que debe y no deja nada sin liberar, también en el ejecutable", async () => {
    const results = await Promise.all(PROGRAMS.flatMap(({ source }) =>
        [false, true].map(isExecutable => run(source, { files: INCLUDED, isExecutable }))));

    results.forEach((result, index) => {
        const { id, output } = PROGRAMS[index >> 1];

        assert.deepEqual(result, { status: 0, output, errors: [] }, id);
    });
});

test("el editor no encuentra nada que señalar, explica cada nombre y ya tienen el formato del kit", () => {
    const intelligence = new LanguageIntelligenceService({ sourceResolver: new MemorySourceResolver(INCLUDED) });

    for (const { id, source } of [...PROGRAMS, { id: "inventario", source: INCLUDED["/p/inventario.clrs"] }]) {
        const snapshot = analyzeInEditor(source);
        const services = [new SemanticCallDiagnosticsService(), new MemoryDiagnosticsService()];

        assert.deepEqual([...snapshot.diagnostics, ...services.flatMap(service => service.diagnose(snapshot))].map(({ message }) => message), [], id);
        assert.equal(new CLRSFormatter().format(source, { ast: snapshot.ast, tabSize: 4, insertSpaces: true }), source, id);

        const index = getSemanticNavigationIndex(snapshot);

        for (const { image, startLine, startColumn } of tokenizeSource(source).filter(token => /^[A-Za-z_]\w*$/u.test(token.image))) {
            const position = { line: startLine, column: startColumn };
            const definitions = index.getDefinitionsAt(position).map(({ location }) => `${location.sourceId}:${location.startLine}:${location.startColumn}`);

            assert.notEqual(intelligence.getHover({ sourceCode: source, snapshot, position }), null, `${id}: «${image}» en la línea ${startLine}`);
            assert.equal(new Set(definitions).size, definitions.length, `${id}: «${image}» en la línea ${startLine}`);
        }
    }
});

test("el diagrama reproduce cada programa sin saltos, y el depurador se detiene en cada instrucción", async () => {
    await Promise.all(ALONE.map(async ({ id, source }) => {
        const events = await runDebugged(directory, source, { isDebugging: false });
        const traces = new ExecutionTraceService();
        const { traceId } = traces.start({ sourcePath: MAIN, documentVersion: 1 });

        events.filter(({ type }) => type !== "coverage").forEach(event => traces.accept(traceId, event));

        const model = readDiagram(source);
        const { steps, status } = createDiagramPlaybackTrace(model, localizeTraceSteps(traces.getSnapshot()));
        const figures = steps.map(step => findDiagramExecutionNode(model, step));
        const jumps = steps.filter(({ presentation: { kind, incomingTransition } }, index) => index > 0 && incomingTransition.edgeIds.length === 0 &&
            figures[index] !== figures[index - 1] && !/entry|return|exit|call/u.test(kind));

        assert.deepEqual([status ?? "correct", figures.includes(null) || figures.includes(undefined), jumps], ["correct", false, []], id);

        const session = { stopOnEntry: true, commands: Array(300).fill("stepIn"), breakpoints: [] };

        assert.deepEqual(readStops(await runDebugged(directory, source, session)), predictStops(listVisits(source, events), session), id);
    }));
});

test("se sabe lo que cuesta cada función que no depende de cuántos nodos hay, y de las demás se dice por qué", () => {
    for (const { id, source, complexity = {} } of ALONE) {
        const concluded = Object.fromEntries(Object.entries(analyzeSource(source)).map(([name, { text }]) => [name, withoutCodes(text)]));

        assert.deepEqual(Object.fromEntries(Object.keys(complexity).map(name => [name, concluded[name]])), complexity, id);

        const { ast, semanticModel } = new CompilationService().prepareSource(source, MAIN);

        for (const { name, worst } of complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(ast, { semanticModel })).functions) {
            assert.ok(concluded[name] !== "?" || worst.reasons.some(({ message }) => message.length > 0), `${id}: ${name}`);
        }
    }
});

test("los programas de las instrucciones de Copilot funcionan, y los errores que citan son los reales", async () => {
    const instructions = readFileSync(new URL("../copilot/clrs.instructions.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const [, guide] = /\n## Biblioteca de memoria\n([^]*?)\n## /u.exec(instructions);
    const examples = [...guide.matchAll(/```clrs\n([^]*?)\n```/gu)].map(([, source]) => `${source}\n`);

    assert.deepEqual((await Promise.all(examples.map(source => run(source)))).map(({ output, errors }) => [output, errors]), [[["9"], []], [["3 2"], []], [["12"], []]]);
    assert.deepEqual(examples.flatMap(source => new MemoryDiagnosticsService().diagnose(analyzeInEditor(source))), []);

    // Cada cita, con un programa que da ese error.
    const quoted = [...guide.matchAll(/^- «(?:… )?([^«»]+)…»/gmu)].map(([, text]) => text);
    const failures = await Promise.all([
        ["x = Reservar(Nodo)", "Liberar(x)", "escribir x.clave"], ["x = ReservarConPropiedad(Nodo)", "z = x"],
        ["x = ReservarConPropiedad(Nodo)", "p = Prestar(x)", "x.clave = 1"], ["x = ReservarEnCero(Nodo)", "escribir x.siguiente.clave"],
        ["x = Reservar(Nodo)", "escribir x.clave"], ["x = Reservar(Nodo)"]
    ].map(lines => run(`${MEM}Nodo\n    clave: Entero32\n    siguiente: Puntero\n${main(...lines)}`)));

    assert.deepEqual(quoted.filter((text, index) => !failures[index]?.errors.join("\n").includes(text)), []);
    assert.equal(quoted.length, failures.length);
});

test("las pruebas del inventario pasan y ejecutan todos sus métodos", async () => {
    const [source, sourcePath] = [read("memory/inventario/inventario.prueba.clrs"), "/p/inventario.prueba.clrs"];
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(INCLUDED) });
    const { ast, linked, sources, semanticModel } = service.prepareSource(source, sourcePath);
    const { results, coveragePoints } = await new TestExecutor({ generator: service.generator, sessionProcess: new TestSessionProcess() }).execute({
        program: { ast, sources, semanticModel, sourceCode: source, sourcePath, rootAST: linked.root.frontend.ast }, measuresCoverage: true
    });
    const [[, { summary }]] = collectTestCoverage(coveragePoints, results.map(({ coverage }) => coverage));

    assert.deepEqual(results.map(({ status }) => status), Array(5).fill("passed"));
    assert.deepEqual([summary.coveredFunctions, summary.totalFunctions], [5, 5]);
});
