import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";

import { DebugConnection } from "../../extension/sdk/DebugConnection.js";
import { createWorkspaceCapabilities } from "../../extension/security/WorkspaceCapabilities.js";
import { runSdkTests } from "../../extension/testing/SdkTestRun.js";
import { TestCoverageReporter } from "../../extension/testing/TestCoverageReporter.js";
import { TestCoverageStore } from "../../extension/testing/TestCoverageStore.js";
import { TestDebugger } from "../../extension/testing/TestDebugger.js";
import { TestResultStore } from "../../extension/testing/TestResultStore.js";
import { TestRunController } from "../../extension/testing/TestRunController.js";
import { TestTree } from "../../extension/testing/TestTree.js";
import { TestWorkspace } from "../../extension/testing/TestWorkspace.js";
import { SDK } from "./InstalledSdk.js";
import { openLanguageServer } from "./OpenLanguageServer.js";

/**
 * El panel de pruebas con un VS Code de mentira y CLRS SDK de verdad, que lee, ejecuta y depura.
 */

// Los archivos sólo están en la memoria: al SDK se le dan como documentos sin guardar. La carpeta sí es real.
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
                },
                async stat(uri) {
                    const isPresent = path.relative(ROOT, uri.fsPath).replaceAll("\\", "/") in files ||
                        documents.some(document => document.uri === uri && document.isDeleted !== true);

                    if (!isPresent) { throw new Error("no existe"); }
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
 * El depurador de VS Code, reducido a lo que hace al abrir una sesión: hablar con `clrs dap`.
 * `onEvent` recibe cada aviso y puede responder.
 */
function createDebug({ breakpoints = [], onEvent = () => {}, starts = true }) {
    const listeners = { start: new Set(), custom: new Set(), terminate: new Set() };
    const listen = kind => listener => {
        listeners[kind].add(listener);

        return { dispose: () => listeners[kind].delete(listener) };
    };
    const tell = (kind, value) => { for (const listener of listeners[kind]) { listener(value); } };
    const debug = {
        sessions: [],
        onDidStartDebugSession: listen("start"),
        onDidReceiveDebugSessionCustomEvent: listen("custom"),
        onDidTerminateDebugSession: listen("terminate"),
        stopDebugging: session => session.request("disconnect"),
        async startDebugging(folder, configuration, options) {
            const session = { folder, configuration, options, events: [], output: "", isTerminated: false };

            debug.sessions.push(session);
            if (!starts) { return false; }

            const end = () => {
                if (session.isTerminated) { return; }
                session.isTerminated = true;
                connection.dispose();
                tell("terminate", session);
            };
            const connection = new DebugConnection(SDK.command, {
                folder: SDK.folder,
                onEvent(event, body) {
                    session.events.push({ event, body });
                    if (event.startsWith("clrs/")) { tell("custom", { session, event, body }); }
                    if (event === "output") { session.output += body.output; }
                    if (event === "terminated") { end(); }
                    onEvent({ event, body }, session);
                },
                onClose: end
            });

            /** Envía una orden y devuelve su respuesta. */
            session.request = async (command, args) => ({ body: await connection.request(command, args) });

            await session.request("initialize", {});
            tell("start", session);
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

let server = null;

export async function openPanel(files, options) {
    server ??= openLanguageServer();

    const connection = await server;
    const vscode = createVSCode(files, options);
    const errors = [];
    const developerLogger = { error: message => errors.push(message) };
    const workspace = new TestWorkspace(vscode.api);

    // En el disco no están: todos son documentos sin guardar, y vale lo que diga el que esté abierto.
    workspace.listUnsaved = () => {
        const texts = new Map(Object.entries(vscode.files).map(([name, text]) => [path.join(ROOT, name), text]));

        for (const { uri, getText } of vscode.documents) { texts.set(uri.fsPath, getText()); }

        return [...texts].map(([file, text]) => ({ path: file, text }));
    };

    const tree = new TestTree({
        vscodeApi: vscode.api, workspace, debounceMs: 1, developerLogger,
        listTests: text => connection.request("clrs/tests", { text })
    });

    vscode.api.debug = createDebug(options?.debug ?? {});

    const coverageStore = new TestCoverageStore();
    const resultStore = new TestResultStore();
    const explained = [];
    const sdk = { find: async () => SDK, explain: error => explained.push(error), ...options?.sdk };
    const runner = new TestRunController({
        vscodeApi: vscode.api, tree, workspace, sdk, resultStore, developerLogger,
        runTests: options?.runTests ?? runSdkTests,
        testDebugger: new TestDebugger({ vscodeApi: vscode.api, debugType: "clrs" }),
        coverageReporter: new TestCoverageReporter({ vscodeApi: vscode.api, coverageStore }),
        capabilities: createWorkspaceCapabilities(vscode.api.workspace)
    }).start();

    await tree.start();

    return { vscode, tree, runner, errors, explained, coverageStore, resultStore };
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
