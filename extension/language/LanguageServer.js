import { LanguageConnection } from "../sdk/LanguageConnection.js";
import { toProtocolRange } from "./LanguageShapes.js";

const NOTICE_MS = 8000;
/** Si se cierra más veces en este tiempo, algo va mal y no sirve de nada volver a abrirlo. */
const RESTARTS = Object.freeze({ count: 4, withinMs: 3 * 60_000 });
/** Los avisos de cambios de un archivo, como los numera LSP. */
const FileChange = Object.freeze({ CREATED: 1, CHANGED: 2, DELETED: 3 });

/**
 * El `clrs lsp` de esta ventana.
 *
 * Se abre en cuanto hay un CLRS SDK y se cambia por otro si ese SDK se actualiza. Mientras tanto le
 * cuenta qué documentos CLRS están abiertos y qué cambia en ellos. Lo que se hace con sus respuestas
 * es cosa de `LanguageFeatures`.
 */
export class LanguageServer {
    #vscode;
    #sdk;
    #languageId;
    #connect;
    #logger;
    #now;
    #connection = null;
    #capabilities = null;
    /** El SDK con el que se abrió. */
    #running = null;
    #opening = Promise.resolve();
    #documents = new Set();
    #watchers = [];
    #subscriptions = [];
    #listeners = { connect: new Set(), disconnect: new Set(), diagnostics: new Set(), program: new Set() };
    #failures = [];
    #refreshing = null;
    #explained = null;
    #isDisposed = false;

    /**
     * @param {{
     *   vscodeApi: any, sdk: import("../sdk/InstalledSdk.js").InstalledSdk, languageId: string, logger?: any,
     *   connect?: (command: string, options: any) => LanguageConnection, now?: () => number
     * }} options
     */
    constructor({
        vscodeApi, sdk, languageId, logger = console, now = Date.now,
        connect = (command, options) => new LanguageConnection(command, options)
    }) {
        this.#vscode = vscodeApi;
        this.#sdk = sdk;
        this.#languageId = languageId;
        this.#logger = logger;
        this.#connect = connect;
        this.#now = now;
    }

    get isConnected() {
        return this.#capabilities != null;
    }

    /** Lo que ofrece el servidor, o null si no hay ninguno. */
    get capabilities() {
        return this.#capabilities;
    }

    /** Termina cuando se sabe si hay servidor. */
    start() {
        const { workspace, window } = this.#vscode;

        this.#subscriptions.push(
            // Quien ejecuta un programa también busca el SDK, y puede encontrar uno recién instalado.
            this.#sdk.onDidChange(sdk => { void this.#open(sdk); }),
            // Volver a la ventana es lo que se hace después de instalarlo o actualizarlo.
            window.onDidChangeWindowState(({ focused }) => { if (focused) { void this.refresh(); } }),
            workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration("clrs.sdk")) { void this.refresh(); } }),
            workspace.onDidChangeWorkspaceFolders(() => { this.#restart(); }),
            workspace.onDidOpenTextDocument(document => { this.#openDocument(document); }),
            workspace.onDidChangeTextDocument(event => { this.#changeDocument(event); }),
            workspace.onDidSaveTextDocument(document => { this.#notifyDocument("textDocument/didSave", document); }),
            workspace.onDidCloseTextDocument(document => { this.#closeDocument(document); })
        );

        return this.refresh();
    }

    /** Busca el SDK y abre su servidor, si no es el que ya está abierto. */
    refresh() {
        this.#refreshing ??= this.#find().finally(() => { this.#refreshing = null; });

        return this.#refreshing;
    }

    /** Termina cuando se sabe si hay servidor, también si se está abriendo otro. */
    async whenSettled() {
        await this.#refreshing;
        await this.#opening;
    }

    /**
     * @returns {Promise<any>} lo que contesta. Falla con `LanguageRequestError` o, si no hay servidor, con lo que falló al buscar el SDK.
     */
    request(method, params, token = null) {
        return this.#connection == null
            ? Promise.reject(this.#explained?.error ?? new Error("CLRS SDK no está disponible."))
            : this.#connection.request(method, params, token);
    }

    onDidConnect(listener) { return this.#listen("connect", listener); }
    onDidDisconnect(listener) { return this.#listen("disconnect", listener); }
    /** Recibe el documento y sus problemas, con la forma de LSP. */
    onDidPublishDiagnostics(listener) { return this.#listen("diagnostics", listener); }
    /** Recibe el URI de un documento cuyo programa cambió por uno de los archivos que incluye. */
    onDidChangeProgram(listener) { return this.#listen("program", listener); }

    dispose() {
        this.#isDisposed = true;
        this.#leave();
        for (const subscription of this.#subscriptions.splice(0)) { subscription.dispose(); }
        for (const listeners of Object.values(this.#listeners)) { listeners.clear(); }
    }

    // El servidor --------------------------------------------------------------

    async #find() {
        try {
            const sdk = await this.#sdk.find();

            this.#explained = null;
            await this.#open(sdk);
        } catch (error) {
            if (this.#isDisposed) { return; }
            this.#leave();
            this.#explain(error);
        }
    }

    /** Se dice una vez, y sólo a quien tiene un programa delante. */
    #explain(error) {
        if (this.#explained?.error.publicMessage !== error.publicMessage) { this.#explained = { error, isShown: false }; }
        if (this.#explained.isShown || this.#ownDocuments().length === 0) { return; }

        this.#explained.isShown = true;
        this.#sdk.explain(error);
    }

    /** Termina cuando el servidor contesta, también si ya se estaba abriendo. */
    #open(sdk) {
        if (!this.#isDisposed && sdk !== this.#running) {
            this.#leave();
            this.#running = sdk;
            this.#opening = this.#connectTo(sdk);
        }

        return this.#opening;
    }

    async #connectTo(sdk) {
        const connection = this.#connect(sdk.command, {
            folder: sdk.folder,
            onNotice: (method, params) => { if (this.#connection === connection) { this.#attend(method, params); } },
            onRequest: (method, params) => { if (this.#connection === connection && method === "client/registerCapability") { this.#watch(params); } },
            onClose: reason => { if (this.#connection === connection) { this.#fail(reason); } }
        });

        this.#connection = connection;
        try {
            const { capabilities } = await connection.request("initialize", this.#describeEditor());

            if (this.#connection !== connection) { return; }

            this.#capabilities = capabilities;
            connection.notify("initialized", {});
            for (const document of this.#ownDocuments()) { this.#openDocument(document); }
            this.#tell("connect", capabilities);
        } catch (error) {
            // Si se cerró, `onClose` ya se ocupa.
            if (this.#connection === connection) { this.#logger.error("Error starting the CLRS language server:", error); }
        }
    }

    #describeEditor() {
        const folders = this.#vscode.workspace.workspaceFolders ?? [];

        return {
            processId: null,
            clientInfo: { name: "CLRS Kit Español" },
            rootUri: folders[0]?.uri.toString() ?? null,
            workspaceFolders: folders.map(({ name, uri }) => ({ name, uri: uri.toString() })),
            capabilities: {
                textDocument: {
                    completion: { completionItem: { snippetSupport: true } },
                    signatureHelp: { signatureInformation: { parameterInformation: { labelOffsetSupport: true } } }
                },
                workspace: { didChangeWatchedFiles: { dynamicRegistration: true, relativePatternSupport: true } }
            },
            initializationOptions: { explanations: true, programChanges: true }
        };
    }

    #restart() {
        const sdk = this.#running;

        if (sdk == null) { return; }
        this.#leave();
        void this.#open(sdk);
    }

    /** Se cerró sin que nadie se lo pidiera. */
    #fail(reason) {
        const sdk = this.#running;
        const now = this.#now();

        this.#logger.error(`CLRS language server closed. ${reason}`);
        this.#leave();
        this.#failures = [...this.#failures.filter(time => now - time < RESTARTS.withinMs), now];
        if (this.#failures.length <= RESTARTS.count) {
            void this.#open(sdk);
        } else {
            // Se volverá a intentar si el SDK cambia o al abrir otra ventana.
            this.#running = sdk;
            void this.#vscode.window.showErrorMessage(
                "Las ayudas de CLRS SDK se cerraron varias veces seguidas. Vuelve a cargar la ventana para intentarlo de nuevo.");
        }
    }

    /** Se despide del servidor, si hay alguno. */
    #leave() {
        const wasConnected = this.isConnected;

        this.#connection?.dispose();
        this.#connection = null;
        this.#capabilities = null;
        this.#running = null;
        this.#documents.clear();
        for (const watcher of this.#watchers.splice(0)) { watcher.dispose(); }
        if (wasConnected) { this.#tell("disconnect"); }
    }

    #attend(method, params) {
        switch (method) {
            case "textDocument/publishDiagnostics": {
                const document = this.#ownDocuments().find(({ uri }) => uri.toString() === params.uri);

                // Los de un texto que ya cambió no valen: enseguida llegan otros.
                if (document != null && (params.version == null || params.version === document.version)) {
                    this.#tell("diagnostics", document, params.diagnostics);
                }
                break;
            }
            case "clrs/programChanged":
                this.#tell("program", params.uri);
                break;
            case "window/showMessage":
                // Un aviso breve, que no interrumpe.
                this.#vscode.window.setStatusBarMessage(params.message, NOTICE_MS);
        }
    }

    /** Lo que pide vigilar: los archivos incluidos pueden estar fuera de las carpetas abiertas. */
    #watch({ registrations }) {
        const { RelativePattern, Uri, workspace } = this.#vscode;

        for (const { globPattern } of registrations.flatMap(({ registerOptions }) => registerOptions.watchers)) {
            const watcher = workspace.createFileSystemWatcher(typeof globPattern === "string"
                ? globPattern
                : new RelativePattern(Uri.parse(globPattern.baseUri), globPattern.pattern));
            const tell = type => uri => {
                this.#connection?.notify("workspace/didChangeWatchedFiles", { changes: [{ uri: uri.toString(), type }] });
            };

            this.#watchers.push(
                watcher.onDidCreate(tell(FileChange.CREATED)), watcher.onDidChange(tell(FileChange.CHANGED)),
                watcher.onDidDelete(tell(FileChange.DELETED)), watcher
            );
        }
    }

    // Los documentos -----------------------------------------------------------

    #ownDocuments() {
        return this.#vscode.workspace.textDocuments.filter(document => this.#isOwn(document));
    }

    #isOwn(document) {
        return document.languageId === this.#languageId && document.isClosed !== true;
    }

    #openDocument(document) {
        if (!this.#isOwn(document)) { return; }
        if (this.#explained != null) { this.#explain(this.#explained.error); }

        const uri = document.uri.toString();

        if (!this.isConnected || this.#documents.has(uri)) { return; }

        this.#documents.add(uri);
        this.#connection.notify("textDocument/didOpen", {
            textDocument: { uri, languageId: this.#languageId, version: document.version, text: document.getText() }
        });
    }

    #changeDocument({ document, contentChanges }) {
        // VS Code también avisa cuando sólo cambia si está guardado.
        if (contentChanges.length === 0 || !this.#documents.has(document.uri.toString())) { return; }

        this.#notifyDocument("textDocument/didChange", document, {
            contentChanges: contentChanges.map(({ range, text }) => ({ range: toProtocolRange(range), text }))
        });
    }

    #notifyDocument(method, document, params = {}) {
        const uri = document.uri.toString();

        if (this.#documents.has(uri)) {
            this.#connection.notify(method, { textDocument: { uri, version: document.version }, ...params });
        }
    }

    #closeDocument(document) {
        const uri = document.uri.toString();

        if (this.#documents.delete(uri)) {
            this.#connection.notify("textDocument/didClose", { textDocument: { uri } });
            this.#tell("diagnostics", document, []);
        }
    }

    #listen(kind, listener) {
        this.#listeners[kind].add(listener);

        return { dispose: () => { this.#listeners[kind].delete(listener); } };
    }

    #tell(kind, ...values) {
        for (const listener of this.#listeners[kind]) { listener(...values); }
    }
}
