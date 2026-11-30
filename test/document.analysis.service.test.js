import test from "node:test";
import assert from "node:assert/strict";

import {
    DocumentAnalysisService
} from "../src/language/analysis/DocumentAnalysisService.js";
import { isDocumentAnalysisCancelled } from "../src/api/host/language.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    CompilationService
} from "../src/compiler/services/CompilationService.js";
import {
    CLRSCodeLensProvider
} from "../extension/providers/CodeLensProvider.js";
import {
    CLRSCostDecorator
} from "../extension/providers/DecoratorProvider.js";
import {
    CLRSStaticDiagnosticsProvider
} from "../extension/providers/StaticDiagnosticsProvider.js";
import {
    CLRSSymbolNavigationProvider
} from "../extension/providers/SymbolNavigationProvider.js";

test("reutiliza frontend, semántica y costo para una misma versión", () => {
    let analysisCount = 0;
    let costCount = 0;
    const ast = {
        type: "Program",
        statements: []
    };
    const semanticModel = {
        globalScope: {}
    };
    const costReport = {
        statementsCost: []
    };
    const service =
        new DocumentAnalysisService({
            languageDiagnosticsService: {
                analyze(sourceCode) {
                    analysisCount += 1;

                    return {
                        ok: true,
                        diagnostics: [],
                        frontend: {
                            sourceCode,
                            ast
                        },
                        semanticModel
                    };
                }
            },
            analyzeCost(receivedAST) {
                costCount += 1;
                assert.equal(
                    receivedAST,
                    ast
                );

                return costReport;
            }
        });
    const document =
        createDocument("dato = 1");
    const first =
        service.analyzeDocument(document);
    const repeated =
        service.analyzeDocument(document);

    assert.equal(repeated, first);
    assert.equal(analysisCount, 1);
    assert.equal(costCount, 0);
    assert.equal(first.ast, ast);
    assert.equal(
        first.semanticModel,
        semanticModel
    );
    assert.equal(
        Object.isFrozen(first),
        true
    );
    assert.equal(first.hasCostAnalysis, false);

    const firstCost =
        first.getCostAnalysisResult();
    const repeatedCost =
        repeated.getCostAnalysisResult();

    assert.equal(repeatedCost, firstCost);
    assert.equal(firstCost.ok, true);
    assert.equal(firstCost.value, costReport);
    assert.equal(costCount, 1);
    assert.equal(first.hasCostAnalysis, true);

    document.sourceCode = "dato = 2";
    document.version += 1;

    const next =
        service.analyzeDocument(document);

    assert.notEqual(next, first);
    assert.equal(analysisCount, 2);
    assert.equal(service.size, 1);
    assert.equal(
        service.peek(
            document.uri.toString()
        ),
        next
    );

    assert.equal(
        service.invalidateDocument(
            document
        ),
        true
    );
    assert.equal(service.size, 0);

    service.dispose();
    service.dispose();

    assert.throws(
        () => service.analyzeDocument(
            document
        ),
        error =>
            error.code ===
            "CLRS_DOCUMENT_ANALYSIS_DISPOSED"
    );
});

test("limita documentos por uso reciente y conserva una sola versión por clave", () => {
    const service =
        new DocumentAnalysisService({
            maximumSnapshots: 2,
            languageDiagnosticsService: {
                analyze(sourceCode) {
                    return {
                        ok: true,
                        diagnostics: [],
                        frontend: {
                            sourceCode,
                            ast: {
                                type: "Program",
                                statements: []
                            }
                        },
                        semanticModel: {}
                    };
                }
            },
            analyzeCost() {
                return {
                    statementsCost: []
                };
            }
        });

    const first = service.analyze({
        key: "file:///uno.clrs",
        version: 1,
        sourceCode: "uno = 1"
    });
    service.analyze({
        key: "file:///dos.clrs",
        version: 1,
        sourceCode: "dos = 2"
    });

    assert.equal(
        service.analyze({
            key: "file:///uno.clrs",
            version: 1,
            sourceCode: "uno = 1"
        }),
        first
    );

    service.analyze({
        key: "file:///tres.clrs",
        version: 1,
        sourceCode: "tres = 3"
    });

    assert.equal(service.size, 2);
    assert.equal(
        service.peek("file:///dos.clrs"),
        null
    );
    assert.equal(
        service.peek("file:///uno.clrs"),
        first
    );

    const updated = service.analyze({
        key: "file:///uno.clrs",
        version: 2,
        sourceCode: "uno = 10"
    });

    assert.notEqual(updated, first);
    assert.equal(service.size, 2);
});

test("un snapshot inválido conserva diagnósticos y no calcula costo", () => {
    const diagnostic = {
        code: "CLRS_PARSER_ERROR",
        message: "Código incompleto."
    };
    let costCount = 0;
    const service =
        new DocumentAnalysisService({
            languageDiagnosticsService: {
                analyze() {
                    return {
                        ok: false,
                        diagnostics: [
                            diagnostic
                        ],
                        frontend: null,
                        semanticModel: null
                    };
                }
            },
            analyzeCost() {
                costCount += 1;
                return {};
            }
        });
    const snapshot = service.analyze({
        key: "file:///invalido.clrs",
        version: 1,
        sourceCode: "si"
    });
    const cost =
        snapshot.getCostAnalysisResult();

    assert.equal(snapshot.ok, false);
    assert.equal(snapshot.ast, null);
    assert.deepEqual(
        snapshot.diagnostics,
        [diagnostic]
    );
    assert.equal(cost.ok, false);
    assert.deepEqual(
        cost.errors,
        [diagnostic]
    );
    assert.equal(costCount, 0);
});

test("las capturas de pruebas no cambian la revisión abierta, incluso tras una expulsión LRU", () => {
    const service = createRevisionService({ maximumSnapshots: 1 });
    const document = createDocument("dato = 4");
    document.version = 4;
    const key = document.uri.toString();
    const current = service.analyzeDocument(document);
    assert.equal(service.analyze({ key, version: 4, sourceCode: "dato = 4" }), current);

    for (const version of [null, 2, 4, 99]) {
        const captured = service.analyze({ key, version, sourceCode: "dato = 0" });
        assert.equal(captured.sourceCode, "dato = 0");
        assert.equal(captured.version, version);
        assert.equal(service.peek(key), current);
    }

    service.analyze({ key: "file:///otro.clrs", sourceCode: "otro = 1" });
    const old = service.analyze({ key, version: 3, sourceCode: "dato = 3" });
    assert.equal(old.sourceCode, "dato = 3");
    assert.equal(service.peek(key), null);
    assert.equal(service.analyzeDocument(document).sourceCode, "dato = 4");
    service.dispose();
});

test("una edición cancela una revisión en cola antes de que entre al frontend", async () => {
    const scheduled = Promise.withResolvers();
    const run = Promise.withResolvers();
    const parses = [];
    const service = createRevisionService({
        scheduleAnalysis(signal) {
            scheduled.resolve(signal);
            return run.promise;
        },
        languageDiagnosticsService: {
            analyze(sourceCode) {
                parses.push(sourceCode);
                return successfulAnalysis(sourceCode);
            }
        }
    });
    const document = createDocument("dato = 1");
    const obsolete = assert.rejects(service.analyzeDocumentAsync(document), isDocumentAnalysisCancelled);
    const oldSignal = await scheduled.promise;

    document.version = 2;
    document.sourceCode = "dato = 2";
    assert.equal(service.observeDocument(document), true);
    assert.equal(oldSignal.aborted, true);
    await obsolete;
    run.resolve();

    const current = await service.analyzeDocumentAsync(document);
    assert.deepEqual(parses, ["dato = 2"]);
    assert.equal(current.version, 2);
    assert.equal(service.peek(document.uri), current);
    service.dispose();
});

test("un análisis que termina tarde no sobrescribe el snapshot de la revisión actual", async () => {
    const started = Promise.withResolvers();
    const finishOld = Promise.withResolvers();
    const service = createRevisionService({
        languageDiagnosticsService: {
            analyze(sourceCode, { signal }) {
                if (sourceCode === "escribir anterior") {
                    started.resolve(signal);
                    return finishOld.promise;
                }
                return successfulAnalysis(sourceCode);
            }
        }
    });
    const document = createDocument("escribir anterior");
    const obsolete = assert.rejects(service.analyzeDocumentAsync(document), isDocumentAnalysisCancelled);
    const oldSignal = await started.promise;

    document.version += 1;
    document.sourceCode = "dato = 2";
    const current = await service.analyzeDocumentAsync(document);
    assert.equal(oldSignal.aborted, true);
    await obsolete;
    finishOld.resolve({
        ok: false,
        diagnostics: [{ code: "CLRS_UNDEFINED_IDENTIFIER" }],
        frontend: null,
        semanticModel: null
    });
    await new Promise(setImmediate);

    assert.equal(service.analyzeDocument(document), current);
    assert.deepEqual(current.diagnostics, []);
    service.dispose();
});

test("dos lectores comparten una revisión y pueden cancelar su espera por separado", async () => {
    const started = Promise.withResolvers();
    const finish = Promise.withResolvers();
    const caller = new AbortController();
    let parses = 0;
    const service = createRevisionService({
        languageDiagnosticsService: {
            analyze(_sourceCode, { signal }) {
                parses += 1;
                started.resolve(signal);
                return finish.promise;
            }
        }
    });
    const document = createDocument("dato = 1");
    const first = assert.rejects(service.analyzeDocumentAsync(document, { signal: caller.signal }), isDocumentAnalysisCancelled);
    const second = service.analyzeDocumentAsync(document);
    const workSignal = await started.promise;
    caller.abort();

    await first;
    assert.equal(workSignal.aborted, false);
    finish.resolve(successfulAnalysis(document.sourceCode));
    const snapshot = await second;
    assert.equal(service.analyzeDocument(document), snapshot);
    assert.equal(parses, 1);
    service.dispose();
});

test("cerrar, reabrir y disponer no dejan que una sesión anterior recupere la misma URI", async () => {
    const suspended = Promise.withResolvers();
    const service = createRevisionService({ scheduleAnalysis: () => suspended.promise });
    const previous = createDocument("dato = 8");
    previous.version = 8;
    const previousJob = assert.rejects(service.analyzeDocumentAsync(previous), isDocumentAnalysisCancelled);
    previous.isClosed = true;
    service.invalidateDocument(previous);

    const reopened = createDocument("dato = 1");
    const current = service.analyzeDocument(reopened);
    assert.equal(current.key, previous.uri.toString());
    assert.equal(current.version, 1);
    assert.equal(service.invalidateDocument(previous), false);
    assert.equal(service.peek(reopened.uri), current);
    assert.throws(() => service.analyzeDocument(previous), isDocumentAnalysisCancelled);
    await previousJob;

    reopened.version += 1;
    const pending = assert.rejects(service.analyzeDocumentAsync(reopened), isDocumentAnalysisCancelled);
    service.dispose();
    suspended.resolve();
    await pending;
    assert.equal(service.peek(reopened.uri), null);
    assert.equal(service.size, 0);
});

test("integra el frontend y el costo reales sin repetir la semántica", () => {
    const compilationService =
        new CompilationService();
    const service =
        new DocumentAnalysisService({
            languageDiagnosticsService:
                new LanguageDiagnosticsService(),
            analyzeCost:
                ast =>
                    compilationService
                        .analyzeCostAST(ast)
        });
    const document = createDocument([
        "PRINCIPAL()",
        "    dato = 1",
        "    escribir dato"
    ].join("\n"));
    const snapshot =
        service.analyzeDocument(document);
    const cost =
        snapshot.getCostAnalysisResult();

    assert.equal(snapshot.ok, true);
    assert.equal(
        snapshot.ast.type,
        "Program"
    );
    assert.ok(snapshot.semanticModel);
    assert.equal(cost.ok, true);
    assert.equal(
        cost.value
            .statementsCost.length,
        1
    );
});

test("diagnósticos, costos y navegación comparten el mismo snapshot", async () => {
    const fake = createFakeVSCode();
    let analysisCount = 0;
    let costCount = 0;
    const service =
        new DocumentAnalysisService({
            languageDiagnosticsService: {
                analyze(sourceCode) {
                    analysisCount += 1;

                    return {
                        ok: true,
                        diagnostics: [],
                        frontend: {
                            sourceCode,
                            ast: {
                                type: "Program",
                                statements: []
                            }
                        },
                        semanticModel: {}
                    };
                }
            },
            analyzeCost() {
                costCount += 1;

                return {
                    statementsCost: []
                };
            }
        });
    const unavailableLegacyAnalysis = {
        execute() {
            throw new Error(
                "No debe usarse la ruta antigua."
            );
        }
    };
    const codeLens =
        new CLRSCodeLensProvider({
            analyzeCostUseCase:
                unavailableLegacyAnalysis,
            documentAnalysisService:
                service,
            vscodeApi: fake.api,
            viewState: {
                showCost: true
            },
            languageId: "clrs-es"
        });
    const decorator =
        new CLRSCostDecorator({
            analyzeCostUseCase:
                unavailableLegacyAnalysis,
            documentAnalysisService:
                service,
            vscodeApi: fake.api,
            viewState: {
                showCost: true
            },
            languageId: "clrs-es"
        });
    const diagnostics =
        new CLRSStaticDiagnosticsProvider({
            vscodeApi: fake.api,
            diagnosticsService: {
                diagnose() {
                    throw new Error(
                        "No debe usarse la ruta antigua."
                    );
                }
            },
            documentAnalysisService:
                service,
            languageId: "clrs-es"
        });
    const navigation =
        new CLRSSymbolNavigationProvider({
            vscodeApi: fake.api,
            documentAnalysisService:
                service,
            languageId: "clrs-es"
        });
    const document =
        createDocument("PRINCIPAL()");
    const editor = {
        document,
        setDecorations(
            _decoration,
            values
        ) {
            this.decorations = values;
        }
    };

    decorator.update(editor);
    codeLens.provideCodeLenses(document);
    assert.deepEqual(
        navigation
            .provideDocumentSymbols(
                document
            ),
        []
    );
    assert.equal(
        await diagnostics.refresh(
            document
        ),
        true
    );

    assert.equal(analysisCount, 1);
    assert.equal(costCount, 1);
    assert.equal(service.size, 1);
    assert.deepEqual(
        editor.decorations,
        []
    );
    assert.deepEqual(
        fake.collection.values,
        []
    );

    diagnostics.clear(document);
    assert.equal(service.size, 0);

    diagnostics.dispose();
    navigation.dispose();
    decorator.dispose();
    codeLens.dispose();
    service.dispose();
});

test("una edición cancela el diagnóstico activo antes del debounce y evita que se publique o registre su error", async () => {
    const fake = createFakeVSCode();
    const started = Promise.withResolvers();
    const oldAnalysis = Promise.withResolvers();
    const language = new LanguageDiagnosticsService();
    const service = createRevisionService({
        languageDiagnosticsService: {
            analyze(sourceCode, { signal }) {
                if (sourceCode === "escribir viejo") {
                    started.resolve(signal);
                    return oldAnalysis.promise;
                }
                return language.analyze(sourceCode, { signal });
            }
        }
    });
    const messages = [];
    const provider = new CLRSStaticDiagnosticsProvider({
        vscodeApi: fake.api,
        diagnosticsService: language,
        documentAnalysisService: service,
        developerLogger: { error: message => messages.push(message) },
        languageId: "clrs-es"
    });
    const document = createDocument("escribir viejo");
    try {
        const stale = provider.refresh(document);
        const workSignal = await started.promise;
        document.version += 1;
        document.sourceCode = "escribir nuevo";
        provider.schedule(document);
        assert.equal(workSignal.aborted, true);
        assert.equal(await provider.refresh(document), true);

        oldAnalysis.reject(new Error("Error de la revisión anterior"));
        assert.equal(await stale, false);
        await new Promise(setImmediate);
        assert.equal(fake.collection.values.length, 1);
        assert.equal(fake.collection.values[0].code, "CLRS_UNDEFINED_IDENTIFIER");
        assert.match(fake.collection.values[0].message, /«nuevo»/u);
        assert.deepEqual(fake.collection.values[0].range.start, { line: 0, character: 9 });
        assert.deepEqual(messages, []);
    } finally {
        provider.dispose();
        service.dispose();
    }
});

function createRevisionService(overrides) {
    return new DocumentAnalysisService({
        scheduleAnalysis: () => undefined,
        analyzeCost: () => ({ statementsCost: [] }),
        languageDiagnosticsService: { analyze: successfulAnalysis },
        ...overrides
    });
}

function successfulAnalysis(sourceCode) {
    return { ok: true, frontend: { sourceCode }, diagnostics: [], semanticModel: null };
}

function createDocument(sourceCode) {
    const uri = {
        value: "file:///programa.clrs",
        toString() {
            return this.value;
        }
    };

    return {
        uri,
        languageId: "clrs-es",
        version: 1,
        isClosed: false,
        sourceCode,
        get lineCount() {
            return this.sourceCode
                .split("\n")
                .length;
        },
        getText() {
            return this.sourceCode;
        },
        lineAt(line) {
            return {
                text:
                    this.sourceCode
                        .split("\n")[line] ??
                    ""
            };
        }
    };
}

function createFakeVSCode() {
    const disposable = () => ({
        dispose() {}
    });
    const collection = {
        values: null,
        set(_uri, values) {
            this.values = values;
        },
        delete() {
            this.values = null;
        },
        clear() {
            this.values = null;
        },
        dispose() {}
    };
    const decoration = disposable();

    class Range {
        constructor(
            startLine,
            startCharacter,
            endLine,
            endCharacter
        ) {
            this.start = {
                line: startLine,
                character: startCharacter
            };
            this.end = {
                line: endLine,
                character: endCharacter
            };
        }
    }

    class EventEmitter {
        constructor() {
            this.event = () => {};
        }

        fire() {}

        dispose() {}
    }

    class CodeLens {
        constructor(range, command) {
            this.range = range;
            this.command = command;
        }
    }

    class Diagnostic {
        constructor(range, message, severity) {
            this.range = range;
            this.message = message;
            this.severity = severity;
        }
    }

    class ThemeColor {
        constructor(id) {
            this.id = id;
        }
    }

    return {
        collection,
        api: {
            Range,
            EventEmitter,
            CodeLens,
            Diagnostic,
            ThemeColor,
            DiagnosticSeverity: {
                Error: 0,
                Warning: 1,
                Information: 2,
                Hint: 3
            },
            DecorationRangeBehavior: {
                OpenClosed: 1
            },
            languages: {
                createDiagnosticCollection() {
                    return collection;
                }
            },
            window: {
                createTextEditorDecorationType() {
                    return decoration;
                }
            },
            workspace: {
                textDocuments: [],
                onDidOpenTextDocument:
                    disposable,
                onDidChangeTextDocument:
                    disposable,
                onDidSaveTextDocument:
                    disposable,
                onDidCloseTextDocument:
                    disposable
            }
        }
    };
}
