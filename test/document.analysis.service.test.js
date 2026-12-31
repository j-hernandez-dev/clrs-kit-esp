import assert from "node:assert/strict";
import test from "node:test";

import { isDocumentAnalysisCancelled } from "../src/api/host/language.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { programReader } from "./support/ProgramReader.js";

/** El análisis que comparten el costo, el diagrama y el informe: uno por revisión de cada documento. */

const succeed = sourceCode => ({ ok: true, ast: { type: "Program", sourceCode }, diagnostics: [], semanticModel: null, linked: null });

function createService({ analyze = succeed, ...options } = {}) {
    return new DocumentAnalysisService({
        programReader: { analyze }, scheduleAnalysis: () => undefined, analyzeCost: () => ({ statementsCost: [] }), ...options
    });
}

function createDocument(sourceCode, uri = "file:///programa.clrs") {
    return { uri, version: 1, isClosed: false, sourceCode, getText() { return this.sourceCode; } };
}

function edit(document, sourceCode) {
    document.version += 1;
    document.sourceCode = sourceCode;
}

test("cada revisión se lee una vez, y su costo se calcula cuando alguien lo pide", async () => {
    const read = [], measured = [];
    const service = createService({
        analyze(sourceCode) { read.push(sourceCode); return succeed(sourceCode); },
        analyzeCost(ast) { measured.push(ast.sourceCode); return { statementsCost: [] }; }
    });
    const document = createDocument("dato = 1");
    const first = await service.analyzeDocumentAsync(document);

    assert.equal(await service.analyzeDocumentAsync(document), first);
    assert.deepEqual([read, measured, Object.isFrozen(first)], [["dato = 1"], [], true]);
    assert.equal(first.getCostAnalysisResult(), first.getCostAnalysisResult());
    assert.deepEqual([first.getCostAnalysisResult().ok, measured], [true, ["dato = 1"]]);

    edit(document, "dato = 2");
    assert.notEqual(await service.analyzeDocumentAsync(document), first);
    assert.deepEqual(read, ["dato = 1", "dato = 2"]);

    service.dispose();
    service.dispose();
    await assert.rejects(service.analyzeDocumentAsync(document), { code: "CLRS_DOCUMENT_ANALYSIS_DISPOSED" });
});

test("recuerda los últimos documentos que se usaron, con una sola revisión de cada uno", async () => {
    const service = createService({ maximumSnapshots: 2 });
    const [one, two, three] = ["uno", "dos", "tres"].map(name => createDocument(`${name} = 1`, `file:///${name}.clrs`));
    const first = await service.analyzeDocumentAsync(one);
    const second = await service.analyzeDocumentAsync(two);

    assert.equal(await service.analyzeDocumentAsync(one), first);
    await service.analyzeDocumentAsync(three);
    assert.equal(await service.analyzeDocumentAsync(one), first);
    assert.notEqual(await service.analyzeDocumentAsync(two), second);
    service.dispose();
});

test("de un programa con errores se conservan los errores, y no se calcula su costo", async () => {
    const problem = { code: "CLRS_PARSER_ERROR", message: "Código incompleto." };
    const service = createService({
        analyze: () => ({ ok: false, ast: null, diagnostics: [problem], semanticModel: null, linked: null }),
        analyzeCost: () => assert.fail("Un programa con errores no tiene costo.")
    });
    const snapshot = await service.analyzeDocumentAsync(createDocument("si"));

    assert.deepEqual([snapshot.ok, snapshot.ast, snapshot.diagnostics], [false, null, [problem]]);
    assert.deepEqual(snapshot.getCostAnalysisResult(), { ok: false, value: null, errors: [problem] });
    service.dispose();
});

test("una edición cancela una revisión en cola antes de que se lea", async () => {
    const scheduled = Promise.withResolvers(), run = Promise.withResolvers(), read = [];
    const service = createService({
        scheduleAnalysis(signal) { scheduled.resolve(signal); return run.promise; },
        analyze(sourceCode) { read.push(sourceCode); return succeed(sourceCode); }
    });
    const document = createDocument("dato = 1");
    const obsolete = assert.rejects(service.analyzeDocumentAsync(document), isDocumentAnalysisCancelled);
    const signal = await scheduled.promise;

    edit(document, "dato = 2");
    const current = service.analyzeDocumentAsync(document);
    await obsolete;
    run.resolve();

    assert.deepEqual([(await current).version, read, signal.aborted], [2, ["dato = 2"], true]);
    service.dispose();
});

test("un análisis que termina tarde no sustituye al de la revisión actual", async () => {
    const started = Promise.withResolvers(), late = Promise.withResolvers();
    const service = createService({
        analyze(sourceCode, { signal }) {
            if (sourceCode !== "anterior") { return succeed(sourceCode); }
            started.resolve(signal);
            return late.promise;
        }
    });
    const document = createDocument("anterior");
    const obsolete = assert.rejects(service.analyzeDocumentAsync(document), isDocumentAnalysisCancelled);
    const signal = await started.promise;

    edit(document, "dato = 2");
    const current = await service.analyzeDocumentAsync(document);
    await obsolete;
    late.resolve({ ...succeed("anterior"), ok: false });
    await new Promise(setImmediate);

    assert.equal(await service.analyzeDocumentAsync(document), current);
    assert.deepEqual([signal.aborted, current.ok], [true, true]);
    service.dispose();
});

test("dos lectores comparten una revisión y pueden cancelar su espera por separado", async () => {
    const started = Promise.withResolvers(), finish = Promise.withResolvers(), caller = new AbortController();
    let count = 0;
    const service = createService({ analyze(_sourceCode, { signal }) { count += 1; started.resolve(signal); return finish.promise; } });
    const document = createDocument("dato = 1");
    const first = assert.rejects(service.analyzeDocumentAsync(document, { signal: caller.signal }), isDocumentAnalysisCancelled);
    const second = service.analyzeDocumentAsync(document);
    const signal = await started.promise;

    caller.abort();
    await first;
    assert.equal(signal.aborted, false);
    finish.resolve(succeed(document.sourceCode));

    assert.equal(await service.analyzeDocumentAsync(document), await second);
    assert.equal(count, 1);
    service.dispose();
});

test("un documento cerrado no recupera su sitio cuando se abre otro con su dirección", async () => {
    const service = createService();
    const previous = createDocument("dato = 8");

    previous.version = 8;
    await service.analyzeDocumentAsync(previous);
    previous.isClosed = true;
    service.invalidateDocument(previous);

    const reopened = createDocument("dato = 1");
    const current = await service.analyzeDocumentAsync(reopened);

    assert.equal(current.version, 1);
    assert.equal(service.invalidateDocument(previous), false);
    await assert.rejects(service.analyzeDocumentAsync(previous), isDocumentAnalysisCancelled);
    assert.equal(await service.analyzeDocumentAsync(reopened), current);

    // Al cerrar la ventana, lo que está en marcha se cancela.
    edit(reopened, "dato = 2");
    const pending = assert.rejects(service.analyzeDocumentAsync(reopened), isDocumentAnalysisCancelled);
    service.dispose();
    await pending;
});

test("lo que se sabía de un documento se descarta, y se avisa, si cambia algo de lo que depende", async () => {
    const service = createService(), told = [];
    const [one, two] = ["uno", "dos"].map(name => createDocument(`${name} = 1`, `file:///${name}.clrs`));
    const [first, second] = [await service.analyzeDocumentAsync(one), await service.analyzeDocumentAsync(two)];
    const subscription = service.onDidInvalidate(uris => told.push(uris));

    service.invalidateDocuments([one.uri]);
    assert.notEqual(await service.analyzeDocumentAsync(one), first);
    assert.equal(await service.analyzeDocumentAsync(two), second);
    service.invalidateDocuments();
    subscription.dispose();
    service.invalidateDocuments();
    assert.deepEqual(told, [[one.uri], [two.uri, one.uri]]);
    service.dispose();
});

test("con CLRS SDK, el costo sale del árbol y de los nombres del programa que leyó", async () => {
    const service = createService({
        analyze: (sourceCode, options) => programReader.analyze(sourceCode, options),
        analyzeCost: (ast, { semanticModel }) => new CostAnalysisVisitor().costAnalysis(ast, { semanticModel })
    });
    const snapshot = await service.analyzeDocumentAsync(createDocument("incluir \"clrs.lib.std\"\nF(A[])\n    retornar Unir(A, \"\")\n"));
    const { value } = snapshot.getCostAnalysisResult();

    assert.deepEqual([snapshot.ok, snapshot.diagnostics], [true, []]);
    assert.equal(value.statementsCost.length, 1);
    assert.equal(snapshot.getDocumentCostAnalysisResult().value, value);
    service.dispose();
});
