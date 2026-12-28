import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
    applicationSuccess
} from "../src/application/ApplicationResult.js";
import {
    createCliApplication
} from "../src/application/composition/createCliApplication.js";
import {
    complexityReportBuilder
} from "../src/complex/report/ComplexityReportBuilder.js";
import {
    MemorySourceResolver
} from "../src/language/linking/SourceResolver.js";
import {
    RunProgramUseCase
} from "../src/application/usecases/RunProgramUseCase.js";
import {
    ApplicationError
} from "../src/errors/ApplicationError.js";
import {
    createExtensionApplication
} from "../extension/composition/createExtensionApplication.js";
import {
    createWebviewApplication
} from "../frontend/src/composition/createWebviewApplication.js";
import {
    DiagramModelStatus
} from "../frontend/src/state/DiagramModelStore.js";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("la raíz de VS Code protege los puertos hasta recibir confianza", async t => {
    const fixture = createFakeVSCode();
    const workspace = fixture.api.workspace;
    workspace.isTrusted = false;

    const application = createExtensionApplication({
        vscodeApi: fixture.api,
        context: {
            extensionPath: "/extension",
            extensionUri: fixture.api.Uri.file("/extension"),
            subscriptions: []
        },
        developerLogger: silentLogger(),
        testRuntimePreparation: { async prepare() { return "gui-ready"; } },
        testSessionProcess: { async run() { return "program-ran"; } }
    });
    t.after(() => application.dispose());

    await application.testing.ready;

    const denial = { code: "CLRS_WORKSPACE_TRUST_REQUIRED" };
    const { testExecutor } = application.testing.runController.runTestsUseCase;
    await assert.rejects(testExecutor.runtimePreparation.prepare({}), denial);
    await assert.rejects(testExecutor.sessionProcess.run({}), denial);

    const descriptor = application.providers.debugAdapterFactory.createDebugAdapterDescriptor();
    const messages = [];
    const adapter = descriptor.implementation;
    adapter.messageEmitter.fire = message => messages.push(message);
    adapter.handleMessage({
        seq: 1, type: "request", command: "launch", arguments: { program: "/workspace/programa.clrs" }
    });
    adapter.handleMessage({ seq: 2, type: "request", command: "configurationDone" });
    const response = messages.find(message => message.type === "response" && message.request_seq === 2);
    assert.equal(response.success, false);
    assert.match(response.message, /modo restringido no permite depurar programas CLRS/u);
    assert.equal(application.debugExecutionTraceService.getSnapshot(), null);

    // La confianza se consulta de nuevo antes de cada acción; no hace falta esperar el evento de concesión.
    workspace.isTrusted = true;
    await application.testing.ready;
    assert.equal(await testExecutor.runtimePreparation.prepare({}), "gui-ready");
    assert.equal(await testExecutor.sessionProcess.run({}), "program-ran");
});

test("la raíz CLI comparte dependencias y aplica su configuración", async () => {
    const requests = [];
    const compilationService = {
        async tryRunSource(
            sourceCode,
            sourcePath
        ) {
            requests.push({
                sourceCode,
                sourcePath
            });

            return applicationSuccess({
                executed: true
            });
        },
        async tryPrepareTestProgram(sourceCode, sourcePath) {
            return applicationSuccess({ sourceCode, sourcePath, rootAST: { statements: [] }, ast: { statements: [] } });
        }
    };
    const application =
        createCliApplication({
            compilationService,
            sourceFileReader: {
                async read() {
                    return "escribir 1";
                }
            },
            resolvePath:
                fileName =>
                    `/resolved/${fileName}`,
            logger: silentLogger(),
            config: {
                successExitCode: 7,
                failureExitCode: 9
            }
        });

    const execution =
        await application.execute([
            "programa.clrs"
        ]);

    assert.equal(execution.exitCode, 7);
    assert.equal(
        application
            .runProgramUseCase
            .compilationService,
        compilationService
    );
    assert.deepEqual(
        requests,
        [{
            sourceCode: "escribir 1",
            sourcePath:
                "/resolved/programa.clrs"
        }]
    );
    assert.equal(
        Object.isFrozen(
            application.config
        ),
        true
    );

    // Un archivo de pruebas usa los mismos códigos: sin ninguna prueba, el de fallo.
    assert.equal((await application.execute(["programa.prueba.clrs"])).exitCode, 9);
    assert.equal(requests.length, 1);
});

test("la raíz de VS Code registra, comparte y libera toda la aplicación", async () => {
    const fake = createFakeVSCode();
    const context = {
        extensionPath: "/extension",
        extensionUri: {
            path: "/extension"
        },
        subscriptions: []
    };
    const webviewLoads = [];
    const application =
        createExtensionApplication({
            vscodeApi: fake.api,
            context,
            loadWebviewHtml() {
                webviewLoads.push("diagram");
                return "";
            },
            loadComplexityReportHtml() {
                webviewLoads.push("complexity-report");
                return "";
            },
            config: {
                initialShowCost: false,
                terminalName:
                    "CLRS test",
                diagramInitialSourceDelay:
                    25
            }
        });

    // Ni un comando sin acción ni una acción que nadie pueda pedir. Sólo la explicación
    // de un error es interna: la abre la bombilla del editor.
    assert.deepEqual(
        [...fake.commandHandlers.keys()].sort(),
        [...manifest.contributes.commands.map(({ command }) => command), "CLRS.explainCorrection"].sort()
    );
    assert.deepEqual(webviewLoads, []);
    assert.equal(fake.webviewPanels.length, 0);

    // Un documento se analiza una sola vez, lo pida quien lo pida.
    const { providers, controllers, hosts, registrations, documentAnalysisService } = application;
    const consumers = [
        "codeLens", "costDecorator", "staticDiagnostics", "symbolNavigation", "callHierarchy", "intelligence",
        "semanticTokens", "rename", "formatting", "codeActions"
    ].map(name => providers[name]);

    for (const consumer of [...consumers, controllers.complexityReport]) {
        assert.equal(consumer.documentAnalysisService, documentAnalysisService, consumer.constructor.name);
    }
    assert.deepEqual(providers.staticDiagnostics.derivedDiagnosticsServices,
        [application.callGraphDiagnosticsService, application.testDiagnosticsService, application.memoryDiagnosticsService]);
    // Las correcciones de los avisos de memoria también se ofrecen.
    assert.deepEqual(providers.codeActions.derivedDiagnosticsServices, [application.memoryDiagnosticsService]);

    assert.deepEqual([registrations.gettingStarted.walkthroughId, registrations.contextualStart.commandId, registrations.copilot.commandId],
        ["clrsGettingStarted", "CLRS.openContextualStart", "CLRS.installCopilotCliSupport"]);
    // La configuración que se indica se une a la de siempre.
    assert.deepEqual([application.viewState.showCost, application.config.diagnosticsDebounceMs, hosts.code.terminalName],
        [false, 300, "CLRS test"]);

    // Depurar no mezcla su traza con la de ▶, que es la que sigue el diagrama.
    assert.notEqual(application.executionTraceService, application.debugExecutionTraceService);
    assert.equal(application.debugExecutionTraceService.traceIdPrefix, "debug-execution");
    assert.deepEqual([hosts.code.sessions.traceService, controllers.diagram.execution.executionTraceService].map(service =>
        service === application.executionTraceService), [true, true]);
    assert.deepEqual([hosts.debugCode.sessions.traceService, providers.debugAdapterFactory.executionTraceService].map(service =>
        service === application.debugExecutionTraceService), [true, true]);
    await application.testing.ready;
    // Sin pruebas en el espacio de trabajo no se ocupa el panel.
    assert.equal(fake.testControllers.length, 0);
    const { tree, runController, coverageStore } = application.testing;
    assert.equal(tree.controller, null);
    assert.deepEqual([runController.profile, runController.debugProfile, runController.coverageProfile], [null, null, null]);
    assert.equal(runController.tree, tree);
    assert.equal(
        runController.runTestsUseCase.testExecutor.generator,
        application.compilationService.generator
    );
    assert.equal(
        runController.testDebugger.traceService,
        application.debugExecutionTraceService
    );
    // El diagrama muestra lo que miden las pruebas.
    assert.equal(application.controllers.diagram.execution.testCoverageStore, coverageStore);
    assert.equal(
        context.subscriptions[0],
        application
    );
    assert.deepEqual(webviewLoads, []);

    application.dispose();
    application.dispose();

    assert.equal(application.lifecycle.resources.length, 0);
    assert.ok(
        fake.disposables.every(
            item => item.disposed
        )
    );
    assert.equal(
        fake.decoration.disposed,
        true
    );
    assert.ok(
        fake.emitters.every(
            item => item.disposed
        )
    );
    assert.ok(
        fake.testControllers.every(
            item => item.disposed
        )
    );
});

test("el costo que muestra el editor usa la versión de biblioteca que ve cada archivo", t => {
    const fake = createFakeVSCode();
    const application = createExtensionApplication({
        vscodeApi: fake.api,
        context: {
            extensionPath: "/extension",
            extensionUri: fake.api.Uri.file("/extension"),
            subscriptions: []
        },
        developerLogger: silentLogger(),
        sourceResolver: new MemorySourceResolver({
            "/p/util.clrs": [
                "incluir \"clrs.lib.std\"",
                "Recorrer(A[])",
                "    para i = 1 hasta Longitud(A)",
                "        escribir i"
            ].join("\n")
        })
    });
    t.after(() => application.dispose());

    const cost = application.documentAnalysisService.analyzeDocument({
        uri: "main",
        version: 1,
        sourcePath: "/p/main.clrs",
        getText: () => "incluir \"./util.clrs\"\nLongitud(A[])\n    retornar 5"
    }).getCostAnalysisResult();

    assert.equal(cost.ok, true);
    assert.deepEqual(
        complexityReportBuilder.build(cost.value).functions
            .map(item => [item.name, item.worst.conclusion.notation]),
        [["Recorrer", "Θ(n)"], ["Longitud", "Θ(1)"]]
    );
});

test("un fallo de registro DAP libera la capacidad incompleta y las previas sin ocultar la causa", () => {
    const fake = createFakeVSCode();
    const failure = new Error("registro DAP interrumpido");
    fake.api.debug.registerDebugAdapterDescriptorFactory = () => { throw failure; };
    const reported = [];
    let factoryDisposals = 0;
    const context = {
        extensionPath: "/extension",
        extensionUri: { path: "/extension" },
        subscriptions: []
    };

    assert.throws(() => createExtensionApplication({
        vscodeApi: fake.api,
        context,
        debugAdapterFactory: {
            dispose() {
                factoryDisposals += 1;
                throw new Error("limpieza de la fábrica");
            }
        },
        developerLogger: { error(...args) { reported.push(args); } }
    }), error => error === failure);

    assert.equal(context.subscriptions.length, 0);
    assert.equal(factoryDisposals, 1);
    assert.ok(fake.disposables.every(item => item.disposed));
    assert.ok(fake.emitters.every(item => item.disposed));
    assert.equal(reported.length, 1);
    assert.ok(reported[0][1] instanceof AggregateError);
});


test("la vista del diagrama se cierra una sola vez y nunca analiza el programa", () => {
    let disconnectCount = 0;
    const bridge = {
        connect: () => () => {},
        navigateToLocation: () => true,
        requestDiagramEdit: () => "diagram-edit-1",
        disconnect() { disconnectCount += 1; }
    };
    const application = createWebviewApplication({ bridge });

    assert.equal(application.store.getState().status, DiagramModelStatus.IDLE);
    assert.equal(application.store.getState().model, null);

    application.dispose();
    application.dispose();

    assert.equal(disconnectCount, 1);
});

test("una composición incompleta falla con error estructurado", () => {
    assert.throws(
        () => new RunProgramUseCase(),
        error =>
            error instanceof
                ApplicationError &&
            error.code ===
                "CLRS_APPLICATION_CONFIGURATION_ERROR" &&
            error.diagnostics[0]
                .dependency ===
                "compilationService"
    );

    assert.throws(
        () =>
            createExtensionApplication({
                vscodeApi: {},
                context: {
                    subscriptions: []
                }
            }),
        error =>
            error instanceof
                ApplicationError &&
            error.code ===
                "CLRS_APPLICATION_CONFIGURATION_ERROR"
    );
});

function silentLogger() {
    return {
        log() {},
        error() {}
    };
}

function createFakeVSCode() {
    const commandHandlers =
        new Map();
    const disposables = [];
    const emitters = [];
    const webviewPanels = [];
    const testControllers = [];
    const disposable = () => {
        const item = {
            disposed: false,
            dispose() {
                item.disposed = true;
            }
        };

        disposables.push(item);

        return item;
    };
    const decoration = disposable();

    class EventEmitter {

        constructor() {
            this.disposed = false;
            this.event = () => {};
            emitters.push(this);
        }

        fire() {}

        dispose() {
            this.disposed = true;
        }
    }

    class ThemeColor {

        constructor(id) {
            this.id = id;
        }
    }

    class DebugAdapterInlineImplementation {

        constructor(implementation) {
            this.implementation =
                implementation;
        }
    }

    class SemanticTokensLegend {

        constructor(
            tokenTypes,
            tokenModifiers
        ) {
            this.tokenTypes = tokenTypes;
            this.tokenModifiers =
                tokenModifiers;
        }
    }

    class SemanticTokensBuilder {

        constructor() {
            this.entries = [];
        }

        push(...entry) {
            this.entries.push(entry);
        }

        build() {
            return {
                entries: this.entries
            };
        }
    }

    class TestMessage {

        constructor(message) {
            this.message = message;
        }
    }

    class Range {

        constructor(...values) {
            this.values = values;
        }
    }

    class Location {

        constructor(uri, range) {
            this.uri = uri;
            this.range = range;
        }
    }

    const Uri = {
        file(filePath) {
            return {
                path: filePath,
                fsPath: filePath,
                toString() {
                    return `file://${filePath}`;
                }
            };
        },
        joinPath(base, ...segments) {
            const root =
                base?.path ??
                base?.fsPath ??
                "";
            const joined = [
                root,
                ...segments
            ].join("/");

            return {
                path: joined,
                fsPath: joined
            };
        }
    };

    return {
        commandHandlers,
        disposables,
        emitters,
        decoration,
        webviewPanels,
        testControllers,
        api: {
            commands: {
                registerCommand(
                    command,
                    handler
                ) {
                    commandHandlers.set(
                        command,
                        handler
                    );
                    return disposable();
                },
                async executeCommand() {
                    return true;
                }
            },
            debug: {
                async startDebugging() {
                    return true;
                },
                async stopDebugging() {
                    return true;
                },
                onDidStartDebugSession() {
                    return disposable();
                },
                onDidTerminateDebugSession() {
                    return disposable();
                },
                registerDebugConfigurationProvider() {
                    return disposable();
                },
                registerDebugAdapterDescriptorFactory() {
                    return disposable();
                }
            },
            languages: {
                registerCodeLensProvider() {
                    return disposable();
                },
                registerDocumentSymbolProvider() {
                    return disposable();
                },
                registerDefinitionProvider() {
                    return disposable();
                },
                registerDocumentLinkProvider() {
                    return disposable();
                },
                registerReferenceProvider() {
                    return disposable();
                },
                registerCallHierarchyProvider() {
                    return disposable();
                },
                registerCompletionItemProvider() {
                    return disposable();
                },
                registerHoverProvider() {
                    return disposable();
                },
                registerSignatureHelpProvider() {
                    return disposable();
                },
                registerInlayHintsProvider() {
                    return disposable();
                },
                registerDocumentSemanticTokensProvider() {
                    return disposable();
                },
                registerRenameProvider() {
                    return disposable();
                },
                registerDocumentFormattingEditProvider() {
                    return disposable();
                },
                registerCodeActionsProvider() {
                    return disposable();
                },
                createDiagnosticCollection() {
                    const collection =
                        disposable();

                    collection.set =
                        () => {};
                    collection.delete =
                        () => {};
                    collection.clear =
                        () => {};

                    return collection;
                }
            },
            window: {
                activeTextEditor: null,
                terminals: [],
                showInformationMessage() {},
                showErrorMessage() {},
                createTextEditorDecorationType() {
                    return decoration;
                },
                createWebviewPanel(
                    viewType,
                    title,
                    viewColumn,
                    options
                ) {
                    const disposeListeners = [];
                    const panel = {
                        viewType,
                        title,
                        viewColumn,
                        options,
                        revealCount: 0,
                        disposed: false,
                        webview: {
                            html: "",
                            cspSource:
                                "vscode-webview://test",
                            async postMessage() {
                                return true;
                            },
                            onDidReceiveMessage() {
                                return disposable();
                            }
                        },
                        onDidDispose(listener) {
                            disposeListeners.push(
                                listener
                            );
                            return disposable();
                        },
                        reveal() {
                            panel.revealCount += 1;
                        },
                        dispose() {
                            if (panel.disposed) {
                                return;
                            }

                            panel.disposed = true;

                            for (
                                const listener
                                of disposeListeners
                            ) {
                                listener();
                            }
                        }
                    };

                    webviewPanels.push(panel);
                    return panel;
                },
                onDidChangeActiveTextEditor() {
                    return disposable();
                },
                onDidChangeVisibleTextEditors() {
                    return disposable();
                }
            },
            workspace: {
                isTrusted: true,
                workspaceFolders: [],
                textDocuments: [],
                fs: {
                    async readFile() {
                        return new Uint8Array();
                    },
                    async stat() {
                        return { type: 1 };
                    }
                },
                async findFiles() {
                    return [];
                },
                createFileSystemWatcher() {
                    const watcher = disposable();

                    watcher.onDidCreate = () =>
                        disposable();
                    watcher.onDidChange = () =>
                        disposable();
                    watcher.onDidDelete = () =>
                        disposable();

                    return watcher;
                },
                onDidOpenTextDocument() {
                    return disposable();
                },
                onDidChangeTextDocument() {
                    return disposable();
                },
                onDidSaveTextDocument() {
                    return disposable();
                },
                onDidCloseTextDocument() {
                    return disposable();
                },
                onDidChangeWorkspaceFolders() {
                    return disposable();
                },
                getWorkspaceFolder() {
                    return undefined;
                }
            },
            tests: {
                createTestController(id, label) {
                    const controller = {
                        id,
                        label,
                        items: testItemCollection(),
                        disposed: false,
                        createTestItem(
                            itemId,
                            itemLabel,
                            uri
                        ) {
                            return {
                                id: itemId,
                                label: itemLabel,
                                uri,
                                children:
                                    testItemCollection()
                            };
                        },
                        createRunProfile(
                            profileLabel,
                            kind,
                            runHandler,
                            isDefault
                        ) {
                            const profile =
                                disposable();
                            profile.label =
                                profileLabel;
                            profile.kind = kind;
                            profile.runHandler =
                                runHandler;
                            profile.isDefault =
                                isDefault;
                            return profile;
                        },
                        createTestRun() {
                            return {
                                enqueued() {},
                                started() {},
                                skipped() {},
                                failed() {},
                                errored() {},
                                passed() {},
                                appendOutput() {},
                                end() {}
                            };
                        },
                        dispose() {
                            controller.disposed = true;
                        }
                    };

                    testControllers.push(controller);
                    return controller;
                }
            },
            env: {
                clipboard: {
                    async writeText() {}
                }
            },
            EventEmitter,
            DebugAdapterInlineImplementation,
            TestMessage,
            Location,
            Range,
            TestRunProfileKind: {
                Run: 1,
                Debug: 2,
                Coverage: 3
            },
            ThemeColor,
            SemanticTokensLegend,
            SemanticTokensBuilder,
            CodeActionKind: {
                QuickFix: "quickfix"
            },
            DecorationRangeBehavior: {
                OpenClosed: 1
            },
            ViewColumn: {
                Beside: 2
            },
            RelativePattern: class {},
            Uri
        }
    };
}

function testItemCollection() {
    const items = new Map();

    return {
        get size() {
            return items.size;
        },
        get(id) {
            return items.get(id);
        },
        replace(values) {
            items.clear();

            for (const value of values) {
                items.set(value.id, value);
            }
        },
        forEach(callback) {
            for (const value of items.values()) {
                callback(value, this);
            }
        },
        [Symbol.iterator]() {
            return items.entries();
        }
    };
}
