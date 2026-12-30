import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";

import { RunTestsUseCase } from "../../src/application/usecases/RunTestsUseCase.js";
import { CompilationService } from "../../src/compiler/services/CompilationService.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";
import { ExecutionTraceService } from "../../src/runtime/ExecutionTraceService.js";
import { TestExecutor, TestSessionProcess } from "../../src/testing/index.js";
import { CLRSDebugAdapter } from "../../extension/debug/CLRSDebugAdapter.js";
import { CLRSDebugSources } from "../../extension/debug/CLRSDebugSources.js";
import { createWorkspaceCapabilities } from "../../extension/security/WorkspaceCapabilities.js";
import { TestCoverageReporter } from "../../extension/testing/TestCoverageReporter.js";
import { TestCoverageStore } from "../../extension/testing/TestCoverageStore.js";
import { TestResultStore } from "../../extension/testing/TestResultStore.js";
import { TestDebugger } from "../../extension/testing/TestDebugger.js";
import { TestRunController } from "../../extension/testing/TestRunController.js";
import { TestTree } from "../../extension/testing/TestTree.js";
import { TestWorkspace } from "../../extension/testing/TestWorkspace.js";

/**
 * El panel de pruebas con un VS Code de mentira y todo lo demás real: el
 * ejecutor, sus procesos y el depurador.
 */

// Los archivos sólo están en la memoria, pero los procesos arrancan en una carpeta real.
export const ROOT = path.resolve(os.tmpdir());

class Collection {
    #items = new Map();
    constructor(parent) { this.parent = parent; }
    get size() { return this.#items.size; }
    get(id) { return this.#items.get(id); }
    add(item) { item.parent = this.parent; this.#items.set(item.id, item); }
    delete(id) { this.#items.delete(id); }
    replace(items) { this.#items.clear(); items.forEach(item => this.add(item)); }
    forEach(callback) { [...this.#items.values()].forEach(callback); }
}

/** Un VS Code con esos archivos, que guarda lo que recibe cada ejecución. */
function createVSCode(files, { isTrusted = true } = {}) {
    const uriOf = fsPath => ({ scheme: "file", fsPath, toString: () => `file:///${fsPath.replaceAll("\\", "/")}` });
    const uris = new Map(Object.keys(files).map(name => [name, uriOf(path.join(ROOT, name))]));
    const listeners = {};
    const listen = name => callback => { listeners[name] = callback; return { dispose() { delete listeners[name]; } }; };
    const folder = { name: "proyecto", uri: uriOf(ROOT) };
    const runs = [];
    const controllers = [];
    const documents = [];
    const shown = [];

    return {
        files, uris, shown, runs, controllers, documents, uriOf,
        emit: (name, value) => listeners[name]?.(value),
        api: {
            TestRunProfileKind: { Run: 1, Debug: 2, Coverage: 3 },
            TestRunRequest: class { constructor(include, exclude, profile) { Object.assign(this, { include, exclude, profile }); } },
            TestTag: class { constructor(id) { this.id = id; } },
            TestMessage: class { constructor(message) { this.message = message; } },
            Range: class { constructor(...values) { this.values = values; } },
            Location: class { constructor(uri, range) { Object.assign(this, { uri, range }); } },
            TestCoverageCount: class { constructor(covered, total) { Object.assign(this, { covered, total }); } },
            FileCoverage: class { constructor(uri, statementCoverage) { Object.assign(this, { uri, statementCoverage }); } },
            StatementCoverage: class { constructor(executed, location, branches) { Object.assign(this, { executed, location, branches }); } },
            BranchCoverage: class { constructor(executed, location, label) { Object.assign(this, { executed, location, label }); } },
            DeclarationCoverage: class { constructor(name, executed, location) { Object.assign(this, { name, executed, location }); } },
            Uri: { file: uriOf },
            workspace: {
                isTrusted, textDocuments: documents, workspaceFolders: [folder],
                getWorkspaceFolder: ({ fsPath }) => path.relative(ROOT, fsPath).startsWith("..") ? undefined : folder,
                findFiles: async () => [...uris].filter(([name]) => name in files && name.endsWith(".prueba.clrs")).map(([, uri]) => uri),
                fs: { async readFile(uri) {
                    const text = files[path.relative(ROOT, uri.fsPath).replaceAll("\\", "/")];
                    if (text == null) { throw new Error("no existe"); }
                    return new TextEncoder().encode(text);
                } },
                createFileSystemWatcher(pattern) {
                    // «**» es el que vigila las carpetas.
                    const name = kind => pattern === "**" ? `folder-${kind}` : kind;

                    return {
                        onDidCreate: listen(name("create")), onDidChange: listen(name("change")), onDidDelete: listen(name("delete")), dispose() {}
                    };
                },
                onDidOpenTextDocument: listen("open"), onDidChangeTextDocument: listen("edit"), onDidChangeWorkspaceFolders: listen("folders")
            },
            window: {
                showTextDocument: async uri => { shown.push(["document", uri.fsPath]); },
                showInformationMessage: async text => { shown.push(["message", text]); }
            },
            tests: { createTestController(id, label) {
                const controller = {
                    id, label, items: new Collection(), profiles: [], isDisposed: false,
                    createTestItem: (itemId, itemLabel, uri) => {
                        const item = { id: itemId, label: itemLabel, uri, tags: [] };
                        item.children = new Collection(item);
                        return item;
                    },
                    createRunProfile(...values) { const profile = { values, dispose() {} }; controller.profiles.push(profile); return profile; },
                    createTestRun(request, name) {
                        const events = [];
                        const record = kind => (item, ...values) => events.push([kind, item, ...values]);
                        const run = {
                            request, name, events, output: "", isEnded: false, coverages: new Set(),
                            addCoverage(coverage) { run.coverages.add(coverage); },
                            ...Object.fromEntries(["enqueued", "started", "passed", "failed", "errored", "skipped"].map(kind => [kind, record(kind)])),
                            appendOutput(text) { run.output += text; }, end() { run.isEnded = true; }
                        };
                        runs.push(run);
                        return run;
                    },
                    dispose() { controller.isDisposed = true; }
                };
                controllers.push(controller);
                return controller;
            } }
        }
    };
}

/**
 * El depurador de VS Code, reducido a lo que hace al abrir una sesión: hablar
 * con el adaptador real de CLRS. `onEvent` recibe cada aviso y puede responder.
 */
function createDebug({ testDebugger, traceService, resolver, breakpoints = [], onEvent = () => {}, starts = true }) {
    const terminated = new Set();
    const debug = {
        breakpoints: breakpoints.map(() => ({ enabled: true })),
        sessions: [],
        onDidTerminateDebugSession(listener) {
            terminated.add(listener);
            return { dispose: () => terminated.delete(listener) };
        },
        async startDebugging(folder, configuration, options) {
            const session = { folder, configuration, options, events: [], output: "", isTerminated: false };

            debug.sessions.push(session);
            if (!starts) { return false; }

            let sequence = 0;
            const adapter = new CLRSDebugAdapter({
                // VS Code está en otro proceso: entre un aviso y su respuesta, la extensión lee lo que ya envió la prueba.
                messageEmitter: { event() {}, dispose() {}, fire: message => setImmediate(() => receive(message)) },
                executionTraceService: traceService,
                launchProgram: (request, owner) => testDebugger.launch(request, owner),
                createDebugSources: program => new CLRSDebugSources(program, { resolver })
            });
            const receive = message => {
                if (message.type === "response") {
                    session.waiting?.(message);
                    return;
                }
                session.events.push(message);
                if (message.event === "output") { session.output += message.body.output; }
                if (message.event === "terminated") {
                    session.isTerminated = true;
                    adapter.dispose();
                    terminated.forEach(listener => listener(session));
                }
                onEvent(message, session);
            };

            /** Envía una orden y devuelve su respuesta. */
            session.request = (command, args) => new Promise(resolve => {
                session.waiting = resolve;
                adapter.handleMessage({ type: "request", seq: ++sequence, command, arguments: args });
            });

            await session.request("initialize", {});
            await session.request("launch", configuration);
            for (const { path: source, lines } of breakpoints) {
                await session.request("setBreakpoints", { source: { path: source }, breakpoints: lines.map(line => ({ line })) });
            }
            await session.request("configurationDone");

            return true;
        }
    };

    return debug;
}

export async function openPanel(files, options) {
    const vscode = createVSCode(files, options);
    const errors = [];
    const developerLogger = { error: message => errors.push(message) };
    const workspace = new TestWorkspace(vscode.api);
    const tree = new TestTree({ vscodeApi: vscode.api, workspace, debounceMs: 1, developerLogger });
    const sources = Object.fromEntries(Object.entries(files).map(([name, text]) => [path.join(ROOT, name).replaceAll("\\", "/"), text]));
    const compilationService = new CompilationService({ sourceResolver: new MemorySourceResolver(sources) });
    const traceService = new ExecutionTraceService({ parallel: true });
    const testDebugger = new TestDebugger({ vscodeApi: vscode.api, traceService, debugType: "clrs", developerLogger });
    vscode.api.debug = createDebug({ testDebugger, traceService, resolver: new MemorySourceResolver(sources), ...options?.debug });
    const coverageStore = new TestCoverageStore();
    const resultStore = new TestResultStore();
    const runner = new TestRunController({
        vscodeApi: vscode.api, tree, workspace, testDebugger, resultStore, developerLogger,
        coverageReporter: new TestCoverageReporter({ vscodeApi: vscode.api, coverageStore }),
        capabilities: createWorkspaceCapabilities(vscode.api.workspace),
        runTestsUseCase: new RunTestsUseCase({
            compilationService,
            testExecutor: new TestExecutor({ generator: compilationService.generator, sessionProcess: new TestSessionProcess() })
        })
    }).start();

    await tree.start();

    return { vscode, tree, runner, errors, testDebugger, coverageStore, resultStore };
}

export const list = collection => { const items = []; collection.forEach(item => items.push(item)); return items; };
/** El árbol como texto, en el orden en que lo muestra el panel. */
export const draw = collection => list(collection)
    .toSorted((left, right) => (left.sortText ?? left.label).localeCompare(right.sortText ?? right.label))
    .map(item => item.children.size === 0 ? item.label : { [item.label]: draw(item.children) });
export const find = (tree, ...labels) => labels.reduce((collection, label) => {
    const item = list(collection.children ?? collection).find(value => value.label === label);
    assert.ok(item, label);
    return item;
}, tree.controller.items);
/** El último estado de cada elemento de una ejecución. */
export const states = ({ events }) => Object.fromEntries(events.map(([kind, item]) => [item.label, kind]));
export const settle = () => new Promise(resolve => setTimeout(resolve, 40));
