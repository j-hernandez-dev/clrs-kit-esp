import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { collectTestCoverage, TestExecutor, TestSessionProcess } from "../src/testing/index.js";
import { runSdkTests } from "../extension/testing/SdkTestRun.js";
import { WITHOUT_SDK } from "./support/InstalledSdk.js";
import { find, openPanel, ROOT } from "./support/TestPanelHarness.js";

/**
 * La cobertura: qué código de los archivos que se prueban ejecuta cada prueba,
 * cómo se reúne y qué reciben VS Code y el diagrama.
 */

const TEST_PATH = "/p/orden.prueba.clrs";
const PROGRAM_PATH = "/p/orden.clrs";
const TST = "incluir \"clrs.lib.tst\"\n";
const TESTS = `${TST}incluir "./orden.clrs"\n`;

const PROGRAM = `Mayor(A, n)
    mayor = A[0]
    para i = 1 hasta n - 1
        si A[i] > mayor
            mayor = A[i]
    retornar mayor

SinPrueba(x)
    retornar x * 2

Principal()
    escribir Mayor([1, 2], 2)
`;

async function measure(source, { files = { [PROGRAM_PATH]: PROGRAM }, session, runtimePreparation, ...request } = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
    const { ast, linked, sources, semanticModel } = service.prepareSource(source, TEST_PATH);
    const outcome = await new TestExecutor({
        generator: service.generator, sessionProcess: new TestSessionProcess(session), runtimePreparation
    }).execute({
        program: {
            ast, sources, sourceCode: source, sourcePath: TEST_PATH, rootAST: linked?.root.frontend.ast ?? ast,
            semanticModel: semanticModel ?? service.languageAnalysis.analyzeAST(ast)
        },
        measuresCoverage: true, ...request
    });

    return { ...outcome, files: collectTestCoverage(outcome.coveragePoints, outcome.results.map(({ coverage }) => coverage)) };
}

/** Los puntos como texto: línea, clase y veces. En una condición, cuántas se cumplió y cuántas no. */
const describe = coverage => coverage.points
    .map(({ kind, name, location, hitCount, outcomeCounts }) => [location.startLine,
        `${location.startLine} ${name ?? kind}: ${outcomeCounts == null ? hitCount : `${outcomeCounts.true}/${outcomeCounts.false}`}`])
    .toSorted(([left], [right]) => left - right)
    .map(([, text]) => text);

// Medición ------------------------------------------------------------------------------------

test("mide los archivos incluidos y no el de las pruebas", async () => {
    const { results, coveragePoints, files } = await measure([
        `${TESTS}`, "ProbarMayor(caso, A, esperado)", "    AfirmarIgual(esperado, Mayor(A, 3))",
        "CasosMayor()", "    retornar [[\"crece\", [1, 2, 3], 3], [\"baja\", [3, 2, 1], 3]]"
    ].join("\n"));

    assert.deepEqual(results.map(({ status }) => status), ["passed", "passed"]);
    assert.deepEqual([...files.keys()], [PROGRAM_PATH]);

    const coverage = files.get(PROGRAM_PATH);
    // Lo que nadie prueba también aparece, con cero.
    assert.deepEqual(describe(coverage).toSorted(), [
        "1 Mayor: 2", "2 statement: 2", "3 loop: 4/2", "3 statement: 2", "4 branch: 2/2", "5 statement: 2", "6 statement: 2",
        "8 SinPrueba: 0", "9 statement: 0", "11 Principal: 0", "12 statement: 0"
    ].toSorted());
    assert.deepEqual([coverage.complete, coverage.testCount, coverage.evidenceTestCount], [true, 2, 2]);
    assert.deepEqual([coverage.summary.coveredFunctions, coverage.summary.totalFunctions], [1, 3]);
    // Cada caso mide lo suyo: el segundo nunca entra en la condición.
    const [first, second] = results.map(result => describe(collectTestCoverage(coveragePoints, [result.coverage]).get(PROGRAM_PATH)));
    assert.ok(first.includes("5 statement: 2") && second.includes("5 statement: 0"));
});

test("mide cada archivo por separado, aunque coincidan sus posiciones", async () => {
    const { files } = await measure(`${TESTS}ProbarA()\n    AfirmarIgual(3, Uno(1))\n`, { files: {
        [PROGRAM_PATH]: "incluir \"./b.clrs\"\nUno(x)\n    retornar Dos(x) + 1\n",
        "/p/b.clrs": "incluir \"clrs.lib.std\"\nDos(x)\n    retornar x + 1\nNada()\n    retornar 0\n"
    } });

    assert.deepEqual([...files.keys()].toSorted(), ["/p/b.clrs", PROGRAM_PATH]);
    assert.deepEqual(describe(files.get(PROGRAM_PATH)), ["2 Uno: 1", "3 statement: 1"]);
    assert.deepEqual(describe(files.get("/p/b.clrs")), ["2 Dos: 1", "3 statement: 1", "4 Nada: 0", "5 statement: 0"]);
});

test("si las funciones están en el archivo de las pruebas, mide sólo esas funciones", async () => {
    const { files } = await measure([
        `${TST}ProbarDoble(n, esperado)`, "    AfirmarIgual(esperado, Doble(n))",
        "Doble(x)", "    retornar x * 2",
        "CasosDoble()", "    retornar [[1, 2]]",
        "Triple(x)", "    retornar x * 3"
    ].join("\n"));

    assert.deepEqual([...files].map(([name, coverage]) => [name, describe(coverage)]),
        [[TEST_PATH, ["4 Doble: 1", "5 statement: 1", "8 Triple: 0", "9 statement: 0"]]]);

    const empty = await measure(`${TST}ProbarX()\n    AfirmarIgual(1, 1)\n`);
    assert.deepEqual([empty.coveragePoints.length, empty.files.size], [0, 0]);
});

test("cuenta sin límite, y sin pedirla no mide nada", async () => {
    const source = `${TESTS}ProbarMuchas()\n    para i = 1 hasta 20000\n        Mayor([1, 2], 2)\n`;
    const { files, results } = await measure(source);

    assert.equal(results[0].status, "passed");
    assert.ok(describe(files.get(PROGRAM_PATH)).includes("1 Mayor: 20000"));

    const plain = await measure(source, { measuresCoverage: false });
    assert.deepEqual([plain.coveragePoints.length, plain.results[0].coverage, plain.files.size], [0, null, 0]);
});

test("una prueba que falla también mide, y la que no termina deja la cobertura parcial", async () => {
    const { results, files } = await measure([
        `${TESTS}ProbarFalla()`, "    AfirmarIgual(9, Mayor([1, 2], 2))",
        "ProbarCiclo()", "    SinPrueba(1)", "    mientras VERDAD", "        x = 1",
        "ProbarUltima()", "    AfirmarIgual(4, SinPrueba(2))"
    ].join("\n"), { session: { limits: { stepMs: 2500 } } });
    const coverage = files.get(PROGRAM_PATH);

    assert.deepEqual(results.map(({ status }) => status), ["failed", "timed-out", "passed"]);
    assert.equal(results[1].coverage, null);
    assert.ok(describe(coverage).includes("1 Mayor: 1") && describe(coverage).includes("8 SinPrueba: 1"));
    assert.deepEqual([coverage.complete, coverage.testCount, coverage.evidenceTestCount], [false, 3, 2]);
});

test("mide un programa con interfaz gráfica, también lo que responde a sus eventos", async () => {
    const runtimePreparation = new GuiRuntimePreparation({ dependencyManager: { async ensure() {
        return {
            entryUrl: new URL("./fixtures/gui/binding-testing-stub.mjs", import.meta.url).href,
            nodeExecutable: process.execPath, version: "4.1.1", gtkVersion: "4.10"
        };
    } } });
    const { results, files } = await measure(
        `${TESTS}incluir "clrs.lib.gui"\nProbarCampo()\n    Abrir()\n    Establecer("e", "texto", "hola")\n    AfirmarIgual(["hola"], ObtenerSalida())\n`, {
            files: { [PROGRAM_PATH]: [
                "incluir \"clrs.lib.gui\"", "Abrir()", "    Ventana(\"v\", \"Prueba\")", "    CampoEntrada(\"e\")",
                "    Conectar(\"e\", \"cambio\", AlCambiar)", "AlCambiar(id, texto)", "    escribir texto", "Nunca()", "    escribir 1"
            ].join("\n") },
            runtimePreparation, session: { limits: { stepMs: 30000 } }
        });

    assert.deepEqual(results.map(({ status, message }) => [status, message]), [["passed", null]]);
    assert.deepEqual(describe(files.get(PROGRAM_PATH)), [
        "2 Abrir: 1", "3 statement: 1", "4 statement: 1", "5 statement: 1",
        "6 AlCambiar: 1", "7 statement: 1", "8 Nunca: 0", "9 statement: 0"
    ]);
});

// Panel y diagrama ------------------------------------------------------------------------------

const PROJECT = Object.freeze({
    "orden.clrs": PROGRAM,
    "a.prueba.clrs": `${TESTS}ProbarMayor()\n    AfirmarIgual(3, Mayor([1, 3], 2))\nProbarNada()\n    AfirmarIgual(1, 1)\n`,
    "b.prueba.clrs": `${TESTS}ProbarDoble()\n    AfirmarIgual(4, SinPrueba(2))\n`
});
const plain = text => text.replaceAll(/\u001b\[[0-9]*m/gu, "");
const measureInPanel = (runner, request = {}) => runner.coverageProfile.values[2](request);

test("el perfil Cobertura suma lo de todos los archivos de pruebas y da el detalle", { skip: WITHOUT_SDK }, async () => {
    const { vscode, tree, runner, errors, coverageStore } = await openPanel(PROJECT);
    const source = path.join(ROOT, "orden.clrs");
    const { coverageProfile } = runner;

    assert.deepEqual(coverageProfile.values.slice(0, 2), ["Cobertura", 3]);
    await measureInPanel(runner);

    const [run] = vscode.runs;
    const [file, ...others] = run.coverages;
    const nameOf = item => item.label;

    assert.deepEqual([errors, others], [[], []]);
    assert.equal(file.uri.fsPath.toLowerCase().replaceAll("\\", "/"), source.toLowerCase().replaceAll("\\", "/"));
    assert.deepEqual(
        [file.statementCoverage, file.branchCoverage, file.declarationCoverage].map(({ covered, total }) => [covered, total]),
        [[7, 8], [3, 4], [2, 3]]);
    // Sólo las pruebas que pasaron por el archivo.
    assert.deepEqual(file.includesTests.map(nameOf), ["Mayor", "Doble"]);

    const details = await coverageProfile.loadDetailedCoverage(run, file);
    const byLine = line => details.filter(({ location }) => location.values[0] === line - 1);
    assert.deepEqual(byLine(8).map(({ name, executed, location }) => [name, executed, location.values]), [["SinPrueba", 1, [7, 0, 7, 9]]]);
    assert.deepEqual(byLine(4)[0].branches.map(({ label, executed }) => [label, executed]), [["sí", 1], ["no", 0]]);
    assert.deepEqual(byLine(3).find(({ branches }) => branches != null).branches.map(({ label, executed }) => [label, executed]),
        [["continúa", 1], ["termina", 1]]);
    assert.deepEqual(byLine(6)[0].location.values, [5, 4, 5, 18]);

    // Con una prueba, sólo lo suyo. VS Code puede devolver otra copia del elemento.
    const doble = await coverageProfile.loadDetailedCoverageForTest(run, file, { id: find(tree, "b.prueba.clrs", "Doble").id });
    assert.deepEqual(doble.filter(({ executed }) => executed > 0).map(({ location }) => location.values[0]).toSorted(), [7, 8]);
    assert.deepEqual(await coverageProfile.loadDetailedCoverageForTest(run, file, find(tree, "a.prueba.clrs", "Nada")), []);
    assert.deepEqual(await coverageProfile.loadDetailedCoverage({}, file), []);

    // Lo mismo llega al diagrama del archivo que se prueba.
    const { documentVersion, coverage } = coverageStore.getSnapshot(source);
    assert.deepEqual([documentVersion, coverage.testCount, coverage.complete, coverage.summary.coveredPoints], [1, 3, true, 9]);
    assert.equal(coverageStore.getSnapshot(path.join(ROOT, "a.prueba.clrs")), null);
    assert.ok(!plain(run.output).includes("obertura"));
});

test("ejecutar sin cobertura no la reemplaza, y se avisa cuando es parcial o no hay nada que medir", { skip: WITHOUT_SDK }, async () => {
    const { vscode, runner, coverageStore } = await openPanel({
        ...PROJECT, "c.prueba.clrs": `${TESTS}ProbarDatos(x)\n    Mayor([x], 1)\n`,
        "d.prueba.clrs": `${TST}ProbarX()\n    AfirmarIgual(1, 1)\n`
    });
    const outputs = async () => { await measureInPanel(runner); return plain(vscode.runs.at(-1).output); };
    const output = await outputs();

    assert.equal(output.split("Cobertura parcial: una prueba no se pudo medir.").length, 2);
    assert.equal(output.split("Sin cobertura: el archivo sólo tiene pruebas").length, 2);

    const { revision } = coverageStore.getSnapshot(path.join(ROOT, "orden.clrs"));
    await runner.run({});
    assert.equal(coverageStore.getSnapshot(path.join(ROOT, "orden.clrs")).revision, revision);
    assert.equal(vscode.runs.at(-1).coverages.size, 0);
});

test("la cobertura es del documento que se ejecutó, aunque cambie mientras tanto", { skip: WITHOUT_SDK }, async () => {
    const runTests = async (...request) => {
        const outcome = await runSdkTests(...request);

        document.version += 1;
        return outcome;
    };
    const { vscode, tree, runner, coverageStore } = await openPanel(PROJECT, { runTests });
    const document = { uri: vscode.uris.get("orden.clrs"), version: 7, isClosed: false, getText: () => PROGRAM };
    const source = path.join(ROOT, "orden.clrs");

    vscode.documents.push(document);
    await measureInPanel(runner, { include: [find(tree, "a.prueba.clrs")] });
    assert.deepEqual([document.version, coverageStore.getSnapshot(source).documentVersion], [8, 7]);

    // Lo medido con otro texto no se suma: el segundo archivo empieza de nuevo.
    await measureInPanel(runner);
    const { documentVersion, coverage } = coverageStore.getSnapshot(source);
    assert.deepEqual([documentVersion, coverage.testCount], [9, 1]);
});

test("cancelar no publica una cobertura a medias", { skip: WITHOUT_SDK }, async () => {
    const { vscode, runner, coverageStore } = await openPanel({
        "orden.clrs": PROGRAM, "a.prueba.clrs": `${TESTS}ProbarMayor()\n    Mayor([1, 3], 2)\nProbarCiclo()\n    mientras VERDAD\n        x = 1\n`
    });
    let cancel = null;
    const token = { isCancellationRequested: false, onCancellationRequested: listener => { cancel = listener; return { dispose() {} }; } };
    const running = runner.coverageProfile.values[2]({}, token);
    const isStarted = () => vscode.runs[0]?.events.some(([kind, item]) => kind === "started" && item.label === "Ciclo");

    for (const deadline = Date.now() + 20000; !isStarted() && Date.now() < deadline;) {
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    cancel();
    await running;
    assert.equal(vscode.runs[0].coverages.size, 0);
    assert.equal(coverageStore.getSnapshot(path.join(ROOT, "orden.clrs")), null);
});
