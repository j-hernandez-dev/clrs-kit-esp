import { DiagramCommandController } from "../../extension/controllers/DiagramCommandController.js";
import { VSCodeClrsDocumentResolver } from "../../extension/adapters/VSCodeClrsDocumentResolver.js";
import { VSCodeDiagramHost } from "../../extension/adapters/VSCodeDiagramHost.js";
import { WebviewBridge } from "../../frontend/src/extension/Bridge.js";
import { DiagramModelStore } from "../../frontend/src/state/DiagramModelStore.js";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";

/**
 * Los documentos de VS Code, en memoria: con sus versiones y sus avisos. Al volver
 * a abrir un archivo cerrado se crea otro documento, que empieza a contar desde 1.
 *
 * `saveAs` es el nombre que se elige en «Guardar como», o null si se cancela.
 */
export class EditorDouble {
    #events = Object.fromEntries(["open", "change", "close", "select", "activate"].map(name => [name, new Set()]));

    saveAs = null;

    /** @param {Record<string, string>} files por su ruta */
    constructor(files) {
        this.disk = { ...files };
        this.documents = new Map();
        this.editors = new Map();
        this.vscode = this.#createApi();
    }

    /** Abre un archivo y lo muestra. */
    show(path, selection = null) {
        const document = this.open(path);
        const start = document.positionAt(selection?.[0] ?? 0), end = document.positionAt(selection?.[1] ?? 0);
        const editor = {
            document, viewColumn: 1, revealRange() {},
            selection: { start, end, active: end, isEmpty: selection == null || selection[0] === selection[1] }
        };

        this.editors.set(path, editor);
        this.#activate(editor);

        return editor;
    }

    /** Un documento nuevo, que todavía no tiene archivo. */
    showUntitled(name, text) {
        this.documents.set(name, new DocumentDouble(name, text, () => this.#saveUntitled(name) != null));

        return this.show(name);
    }

    /** El foco pasa a donde no hay un editor: el inicio guiado o una ventana de CLRS. */
    focusView() {
        this.#activate(undefined);
    }

    /** El foco pasa al panel Salida, que también es un editor de texto, pero sin columna. */
    focusOutput() {
        this.#activate({ document: { languageId: "Log", uri: { scheme: "output", fsPath: "salida", toString: () => "output:salida" } } });
    }

    open(path) {
        if (!this.documents.has(path)) {
            if (this.disk[path] == null) { throw new Error(`No existe ${path}.`); }

            const document = new DocumentDouble(path, this.disk[path]);

            this.documents.set(path, document);
            this.#fire("open", document);
        }

        return this.documents.get(path);
    }

    /** Cambia un tramo, como al teclear. */
    type(path, start, end, text) {
        const document = this.documents.get(path);

        document.text = document.text.slice(0, start) + text + document.text.slice(end);
        document.version += 1;
        this.#fire("change", { document, contentChanges: [{ rangeOffset: start, rangeLength: end - start, text }] });
    }

    /** Al guardar, VS Code también avisa de un cambio, pero sin ninguno. */
    save(path) {
        const document = this.documents.get(path);

        this.disk[path] = document.text;
        this.#fire("change", { document, contentChanges: [] });
    }

    close(path) {
        const document = this.documents.get(path);

        this.documents.delete(path);
        this.editors.delete(path);
        document.isClosed = true;
        this.#fire("close", document);
    }

    #activate(editor) {
        this.vscode.window.activeTextEditor = editor;
        this.#fire("activate", editor);
    }

    /** Escribe el archivo elegido y cierra el documento sin nombre, con su editor. */
    #saveUntitled(name) {
        const path = this.saveAs;

        if (path == null) { return null; }

        this.disk[path] = this.documents.get(name).text;
        this.close(name);
        this.focusView();

        return path;
    }

    #fire(name, value) {
        for (const listener of [...this.#events[name]]) { listener(value); }
    }

    #on(name) {
        return listener => {
            this.#events[name].add(listener);

            return { dispose: () => this.#events[name].delete(listener) };
        };
    }

    #createApi() {
        const { editors } = this;
        const nothing = () => ({ dispose() {} });

        return {
            Uri: { file: createUri },
            Range: class {
                constructor(start, end, endLine, endCharacter) {
                    [this.start, this.end] = typeof start === "object" ? [start, end]
                        : [{ line: start, character: end }, { line: endLine, character: endCharacter }];
                }
            },
            Selection: class {
                constructor(start, end) { Object.assign(this, { start, end, active: end, isEmpty: true }); }
            },
            WorkspaceEdit: class {
                edits = [];
                replace(uri, range, text) { this.edits.push({ uri, range, text }); }
            },
            RelativePattern: class {},
            ViewColumn: { One: 1 },
            TextEditorRevealType: {},
            window: {
                activeTextEditor: null,
                get visibleTextEditors() { return [...editors.values()]; },
                onDidChangeTextEditorSelection: this.#on("select"),
                onDidChangeActiveTextEditor: this.#on("activate"),
                showTextDocument: async document => {
                    await null;
                    if (document.isClosed) { throw new Error("El documento está cerrado."); }

                    return editors.get(document.uri.fsPath) ?? this.show(document.uri.fsPath);
                }
            },
            workspace: {
                onDidOpenTextDocument: this.#on("open"),
                onDidChangeTextDocument: this.#on("change"),
                onDidCloseTextDocument: this.#on("close"),
                createFileSystemWatcher: () => ({ onDidChange: nothing, onDidCreate: nothing, onDidDelete: nothing, dispose() {} }),
                openTextDocument: async uri => {
                    await null;

                    return this.open(uri.fsPath);
                },
                // Al contrario que `document.save()`, deja a la vista el archivo nuevo.
                save: async uri => {
                    await null;
                    const path = this.#saveUntitled(uri.fsPath);

                    return path == null ? undefined : this.show(path).document.uri;
                },
                applyEdit: async ({ edits }) => {
                    await null;
                    for (const { uri, range, text } of edits) {
                        const document = this.documents.get(uri.fsPath);

                        if (document == null) { return false; }
                        this.type(uri.fsPath, document.offsetAt(range.start), document.offsetAt(range.end), text);
                    }

                    return true;
                }
            }
        };
    }
}

class DocumentDouble {
    version = 1;
    isClosed = false;

    /** @param {(() => boolean)|null} [saveUntitled] si todavía no tiene archivo */
    constructor(path, text, saveUntitled = null) {
        this.isUntitled = saveUntitled != null;
        this.uri = this.isUntitled ? { scheme: "untitled", fsPath: path, toString: () => `untitled:${path}` } : createUri(path);
        this.languageId = this.isUntitled || path.endsWith(".clrs") ? "clrs-es" : "plaintext";
        this.text = text;
        this.save = async () => saveUntitled?.() ?? true;
    }

    getText() { return this.text; }
    validateRange(range) { return range; }

    positionAt(offset) {
        const before = this.text.slice(0, offset).split("\n");

        return { line: before.length - 1, character: before.at(-1).length };
    }

    offsetAt({ line, character }) {
        return this.text.split("\n").slice(0, line).reduce((offset, text) => offset + text.length + 1, 0) + character;
    }
}

function createUri(path) {
    return { scheme: "file", fsPath: path, toString: () => `file:///${path}` };
}

/**
 * El diagramador completo sin VS Code ni navegador: el controlador y el anfitrión
 * reales a un lado, el puente y el estado de la vista al otro, y el protocolo en
 * medio.
 *
 * @param {EditorDouble} editor con un archivo a la vista
 */
export function openDiagrammer(editor, options = {}) {
    const trusted = { check: () => null, require() {} };
    const read = () => ({ ...editor.disk, ...Object.fromEntries([...editor.documents].map(([path, { text }]) => [path, text])) });
    const sourceResolver = {
        canonicalize: path => new MemorySourceResolver(read(), { caseInsensitive: true }).canonicalize(path),
        read: path => new MemorySourceResolver(read(), { caseInsensitive: true }).read(path)
    };
    const host = Object.assign(new VSCodeDiagramHost(editor.vscode, () => "", {
        capabilities: trusted, diagramTitlePrefix: "Diagrama", documentResolver: new VSCodeClrsDocumentResolver(editor.vscode, "clrs-es")
    }), options.host);
    const failures = [], infos = [], results = new Map(), pending = [];
    const store = new DiagramModelStore();
    const view = { store, trail: [], includes: [], results, failures, infos, panels: 0, title: null };
    let toHost = null, toView = null;

    host.createPanel = (_, document) => {
        const panel = {
            postMessage({ type, ...payload }) {
                toView?.({ data: JSON.parse(JSON.stringify({
                    protocol: "diagram", protocolVersion: 1, direction: "host_to_webview", type, payload
                })), origin: "vscode-webview://panel", source: null });

                return true;
            },
            onMessage(listener) {
                toHost = message => listener(message);

                return { dispose() {} };
            },
            onDispose: () => ({ dispose() {} }),
            setTitle(title) { view.title = title; },
            reveal() {},
            dispose() {}
        };

        view.panels += 1;
        view.title = host.panelTitle(document);

        return panel;
    };

    const controller = new DiagramCommandController({
        host, capabilities: trusted, sourceResolver, initialSourceDelay: 0,
        presenter: { info: message => infos.push(message), present: ({ errors }) => failures.push(errors[0]) },
        executionTraceService: { getSnapshot: () => null, subscribe: () => ({ dispose() {} }) },
        documentAnalysisService: new DocumentAnalysisService({
            languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver }), analyzeCost: () => null
        }),
        executeDocument: async () => ({ ok: true }),
        developerLogger: { error() {} }
    });
    const bridge = new WebviewBridge({
        eventTarget: { addEventListener: (_, listener) => { toView = listener; }, removeEventListener() {} },
        acquireVsCodeApi: () => ({
            postMessage: ({ type, payload }) => { pending.push(Promise.resolve().then(() => toHost({ ...payload, type }))); }
        }),
        logger: { warn() {}, error(...details) { throw new Error(details.join(" ")); } }
    });

    controller.toggleDiagram({});
    bridge.connect({
        onDiagramModel: message => store.acceptProjection(message),
        onDocument: ({ bindingId }) => store.startDocument(bindingId),
        onSourceUnavailable: message => store.rejectProjection(message),
        onDiagramEditResult: message => results.set(message.requestId, message),
        onIncludes: ({ includes }) => { view.includes = includes; },
        onTrail: trail => { view.trail = trail; },
        onSelection() {}
    });

    return Object.assign(view, {
        controller, bridge, host,
        /** Deja que termine todo lo que está en camino. */
        async settle() {
            for (let turn = 0; turn < 6; turn += 1) {
                await new Promise(resolve => { setImmediate(resolve); });
                await Promise.all(pending.splice(0));
            }
        }
    });
}
