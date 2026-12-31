import assert from "node:assert/strict";
import test from "node:test";

import { LanguageFeatures } from "../extension/language/LanguageFeatures.js";
import { LanguageServer } from "../extension/language/LanguageServer.js";
import { LanguageConnection, LanguageRequestError } from "../extension/sdk/LanguageConnection.js";
import { SDK } from "./support/InstalledSdk.js";
import { INSTALLED_SDK } from "./support/SdkDouble.js";

/**
 * Las ayudas del editor: lo que se le cuenta a `clrs lsp`, cuándo se abre y se cierra, y cómo llega a
 * VS Code lo que contesta. Lo que contesta en sí se comprueba en CLRS SDK.
 */

const settle = () => new Promise(resolve => { setImmediate(() => setImmediate(resolve)); });

/** Una clase de VS Code reducida a guardar lo que recibe. */
const record = (...names) => class {
    constructor(...values) { names.forEach((name, index) => { if (values[index] !== undefined) { this[name] = values[index]; } }); }
};

class Emitter {
    #listeners = new Set();
    event = listener => { this.#listeners.add(listener); return { dispose: () => this.#listeners.delete(listener) }; };
    fire = value => { this.#listeners.forEach(listener => listener(value)); };
    dispose() { this.#listeners.clear(); }
}

class TextDocument {
    languageId = "clrs-es";
    version = 1;
    constructor(name, text) {
        this.uri = createUri(name.includes(":") ? name : `file:///p/${name}`);
        this.text = text;
    }
    getText() { return this.text; }
}

function createUri(text) { return { text, toString: () => text }; }

/** Un VS Code con esos documentos abiertos. `emit` hace que ocurra algo. */
function createVSCode(documents = []) {
    const names = ["Open", "Change", "Save", "Close"];
    const events = Object.fromEntries([...names, "Configuration", "Folders", "Focus"].map(name => [name, new Emitter()]));
    const providers = new Map(), watched = [], shown = [];
    const diagnostics = new Map();
    const kinds = ["CompletionItem", "Hover", "SignatureHelp", "InlayHints", "DocumentSemanticTokens", "DocumentSymbol", "Definition",
        "Reference", "DocumentLink", "DocumentFormattingEdit", "Rename", "CodeActions", "CallHierarchy"];
    const register = kind => (_selector, provider, ...rest) => {
        providers.set(kind, { provider, rest });

        return { dispose: () => providers.delete(kind) };
    };

    return {
        providers, watched, shown, diagnostics,
        emit: (name, value) => events[name].fire(value),
        /** Lo que contesta un proveedor, como lo pide VS Code. */
        ask: (kind, method, ...args) => providers.get(kind).provider[method](...args),
        api: {
            EventEmitter: Emitter, Uri: { parse: createUri }, RelativePattern: record("base", "pattern"),
            Range: class {
                constructor(...numbers) {
                    this.start = { line: numbers[0], character: numbers[1] };
                    this.end = { line: numbers[2], character: numbers[3] };
                }
            },
            Position: record("line", "character"), Location: record("uri", "range"), TextEdit: record("range", "newText"),
            WorkspaceEdit: class { edits = []; replace(uri, range, newText) { this.edits.push([String(uri), range.start, newText]); } },
            Diagnostic: record("range", "message", "severity"), DiagnosticRelatedInformation: record("location", "message"),
            CodeAction: record("title", "kind"), CodeActionKind: { Empty: { append: kind => `<${kind}>` }, QuickFix: "<quickfix>" },
            CompletionItem: record("label", "kind"), MarkdownString: record("value"), SnippetString: record("value"),
            Hover: record("contents", "range"), SignatureHelp: class {}, SignatureInformation: record("label", "documentation"),
            ParameterInformation: record("label", "documentation"), InlayHint: record("position", "label", "kind"),
            SemanticTokensLegend: record("types", "modifiers"),
            SemanticTokensBuilder: class { tokens = []; constructor(legend) { this.legend = legend; } push(...token) { this.tokens.push(token); } build() { return this; } },
            DocumentSymbol: record("name", "detail", "kind", "range", "selectionRange"), DocumentLink: record("range", "target"),
            CallHierarchyItem: record("kind", "name", "detail", "uri", "range", "selectionRange"),
            CallHierarchyIncomingCall: record("from", "fromRanges"), CallHierarchyOutgoingCall: record("to", "fromRanges"),
            languages: {
                ...Object.fromEntries(kinds.map(kind => [`register${kind}Provider`, register(kind)])),
                createDiagnosticCollection: () => ({
                    set: (uri, items) => diagnostics.set(String(uri), items), delete: uri => diagnostics.delete(String(uri)),
                    clear: () => diagnostics.clear(), dispose() {}
                })
            },
            window: {
                onDidChangeWindowState: events.Focus.event,
                setStatusBarMessage: message => shown.push(message), showErrorMessage: async message => { shown.push(message); }
            },
            workspace: {
                textDocuments: documents, workspaceFolders: [{ name: "p", uri: createUri("file:///p") }],
                ...Object.fromEntries(names.map(name => [`onDid${name}TextDocument`, events[name].event])),
                onDidChangeConfiguration: events.Configuration.event, onDidChangeWorkspaceFolders: events.Folders.event,
                createFileSystemWatcher(pattern) {
                    const [created, changed, deleted] = [new Emitter(), new Emitter(), new Emitter()];
                    const watcher = { pattern, created, changed, deleted, isDisposed: false };

                    watched.push(watcher);
                    return {
                        onDidCreate: created.event, onDidChange: changed.event, onDidDelete: deleted.event,
                        dispose() { watcher.isDisposed = true; }
                    };
                }
            }
        }
    };
}

/** El SDK que encuentra la extensión, que puede cambiar o faltar. */
function createSdk(first = INSTALLED_SDK) {
    const changed = new Emitter();
    const explained = [];
    let found = first, last = null;

    return {
        explained,
        install(next) { found = next; },
        sdk: {
            async find() {
                if (found instanceof Error) { throw found; }
                if (found !== last) { last = found; changed.fire(found); }

                return found;
            },
            explain: error => explained.push(error.publicMessage),
            onDidChange: changed.event
        }
    };
}

const missing = message => Object.assign(new Error("interno"), { publicMessage: message });
const CAPABILITIES = {
    completionProvider: { triggerCharacters: ["."] }, signatureHelpProvider: { triggerCharacters: ["("] },
    semanticTokensProvider: { legend: { tokenTypes: ["function"], tokenModifiers: [] } }
};

/** La extensión con un servidor que guarda lo que se le dice y contesta lo que se le pida. */
function createEditor({ documents = [], sdk: own = createSdk(), now = () => 0 } = {}) {
    const vscode = createVSCode(documents);
    const servers = [], errors = [];
    const server = new LanguageServer({
        vscodeApi: vscode.api, sdk: own.sdk, languageId: "clrs-es", now, logger: { error: (...values) => errors.push(values) },
        connect(command, options) {
            const connection = {
                command, options, told: [], isDisposed: false, answers: { initialize: { capabilities: CAPABILITIES } },
                async request(method, params) {
                    connection.told.push([method, params]);
                    if (connection.answers[method] instanceof Error) { throw connection.answers[method]; }

                    return connection.answers[method] ?? null;
                },
                notify: (method, params) => connection.told.push([method, params]),
                dispose() { connection.isDisposed = true; }
            };

            servers.push(connection);
            return connection;
        }
    });
    const viewState = { showInlayHints: true };
    const features = new LanguageFeatures({ vscodeApi: vscode.api, server, languageId: "clrs-es", viewState, logger: { error: (...values) => errors.push(values) } });

    return { ...own, vscode, server, servers, features, viewState, errors, documents, methods: index => servers[index].told.map(([method]) => method) };
}

// La conexión ----------------------------------------------------------------------------------------------

test("al abrir el servidor se le cuentan los documentos que ya estaban, y después cada cambio", async () => {
    const own = new TextDocument("a.clrs", "x = 1\n");
    const other = Object.assign(new TextDocument("notas.md", ""), { languageId: "markdown" });
    const { vscode, server, servers, methods } = createEditor({ documents: [own, other] });

    assert.equal(server.isConnected, false);
    await server.start();
    assert.equal(server.isConnected, true);
    assert.deepEqual([servers[0].command, servers[0].options.folder], [INSTALLED_SDK.command, INSTALLED_SDK.folder]);
    assert.deepEqual(methods(0), ["initialize", "initialized", "textDocument/didOpen"]);
    assert.deepEqual(servers[0].told[0][1].workspaceFolders, [{ name: "p", uri: "file:///p" }]);

    own.version = 2;
    vscode.emit("Change", { document: own, contentChanges: [] });
    vscode.emit("Change", { document: own, contentChanges: [{ range: { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } }, rangeLength: 1, text: "2" }] });
    vscode.emit("Change", { document: other, contentChanges: [{ text: "x" }] });
    vscode.emit("Open", own);
    vscode.emit("Save", own);
    vscode.emit("Close", own);
    vscode.emit("Close", own);
    // Ni los cambios que no cambian el texto, ni los documentos de otros lenguajes.
    assert.deepEqual(servers[0].told.slice(3), [
        ["textDocument/didChange", { textDocument: { uri: "file:///p/a.clrs", version: 2 },
            contentChanges: [{ range: { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } }, text: "2" }] }],
        ["textDocument/didSave", { textDocument: { uri: "file:///p/a.clrs", version: 2 } }],
        ["textDocument/didClose", { textDocument: { uri: "file:///p/a.clrs" } }]
    ]);
    server.dispose();
    assert.equal(servers[0].isDisposed, true);
});

test("sin SDK se avisa una vez, y sólo a quien tiene un programa delante", async () => {
    const own = createSdk(missing("Falta."));
    const { vscode, server, servers, explained, install, documents } = createEditor({ sdk: own });
    const document = new TextDocument("a.clrs", "");

    await server.start();
    assert.deepEqual([explained, servers.length, server.capabilities], [[], 0, null]);
    documents.push(document);
    vscode.emit("Open", document);
    vscode.emit("Open", document);
    vscode.emit("Focus", { focused: true });
    await settle();
    assert.deepEqual(explained, ["Falta."]);

    // Otro motivo sí se dice.
    install(missing("Es antiguo."));
    vscode.emit("Configuration", { affectsConfiguration: name => name === "clrs.sdk" });
    await settle();
    assert.deepEqual(explained, ["Falta.", "Es antiguo."]);

    // Al volver a la ventana después de instalarlo, empieza a funcionar.
    install(INSTALLED_SDK);
    vscode.emit("Focus", { focused: false });
    await settle();
    assert.equal(servers.length, 0);
    vscode.emit("Focus", { focused: true });
    await settle();
    assert.deepEqual([server.isConnected, vscode.providers.size], [true, 13]);
});

test("un SDK actualizado sustituye al servidor, y uno que se quita retira las ayudas", async () => {
    const { vscode, server, servers, install, sdk, methods } = createEditor({ documents: [new TextDocument("a.clrs", "")] });

    await server.start();
    await server.refresh();
    assert.equal(servers.length, 1);
    // Lo encuentra quien ejecuta un programa.
    install({ ...INSTALLED_SDK, version: "4.1.0" });
    await sdk.find();
    await settle();
    assert.deepEqual(servers.map(({ isDisposed }) => isDisposed), [true, false]);
    assert.deepEqual(methods(1), ["initialize", "initialized", "textDocument/didOpen"]);
    // Las carpetas se dicen al empezar.
    vscode.emit("Folders");
    await settle();
    assert.equal(servers.length, 3);

    install(missing("Ya no está."));
    await server.refresh();
    assert.deepEqual([server.isConnected, vscode.providers.size, servers[2].isDisposed], [false, 0, true]);
    await assert.rejects(server.request("clrs/tests", {}), { publicMessage: "Ya no está." });
});

test("si el servidor se cierra se abre otra vez, pero no sin fin", async () => {
    let now = 0;
    const { vscode, server, servers } = createEditor({ now: () => now });
    const close = async () => { servers.at(-1).options.onClose("Se rompió."); await settle(); };

    await server.start();
    for (let index = 0; index < 4; index += 1) { await close(); }
    assert.deepEqual([servers.length, server.isConnected, vscode.shown], [5, true, []]);
    // Un cierre de uno anterior ya no cuenta.
    servers[0].options.onClose("");
    await settle();
    assert.equal(servers.length, 5);

    // Pasado un rato se vuelve a contar desde cero.
    now = 10 * 60_000;
    for (let index = 0; index < 4; index += 1) { await close(); }
    assert.equal(servers.length, 9);
    await close();
    await server.refresh();
    assert.deepEqual([servers.length, server.isConnected], [9, false]);
    assert.match(vscode.shown[0], /se cerraron varias veces/u);
});

test("los avisos de un texto anterior no se publican, y los de un archivo cerrado se quitan", async () => {
    const document = new TextDocument("a.clrs", "x = \n");
    const { vscode, server, servers, documents } = createEditor({ documents: [document] });
    const publish = (version, ...messages) => servers[0].options.onNotice("textDocument/publishDiagnostics", {
        uri: "file:///p/a.clrs", version,
        diagnostics: messages.map(message => ({ range: { start: { line: 0, character: 4 }, end: { line: 0, character: 5 } }, message, severity: 2, code: "C", source: "CLRS", tags: [1] }))
    });
    const shown = () => [...vscode.diagnostics].map(([uri, items]) => [uri, items.map(({ message, severity, code, tags }) => [message, severity, code, tags])]);
    let refreshes = 0;

    await server.start();
    vscode.ask("InlayHints", "onDidChangeInlayHints", () => { refreshes += 1; });
    document.version = 3;
    publish(2, "viejo");
    assert.deepEqual(shown(), []);
    publish(3, "nuevo");
    assert.deepEqual([shown(), refreshes], [[["file:///p/a.clrs", [["nuevo", 1, "C", [1]]]]], 0]);
    // El mismo texto otra vez: cambió un archivo que incluye, y con él los nombres de sus parámetros.
    publish(3);
    assert.deepEqual([shown(), refreshes], [[], 1]);
    publish(3, "nuevo");
    documents.length = 0;
    vscode.emit("Close", document);
    assert.deepEqual(shown(), []);
    // Lo que llegue tarde no lo recupera.
    publish(3, "nuevo");
    assert.deepEqual(shown(), []);

    servers[0].options.onNotice("window/showMessage", { type: 3, message: "Otros archivos pueden usarlo." });
    assert.deepEqual(vscode.shown, ["Otros archivos pueden usarlo."]);
});

test("se vigilan las carpetas que pide el servidor, y se le dice qué cambió", async () => {
    const { vscode, server, servers } = createEditor();

    await server.start();
    servers[0].options.onRequest("client/registerCapability", { registrations: [{ registerOptions: { watchers: [
        { globPattern: { baseUri: "file:///otra", pattern: "*.clrs" } }, { globPattern: "**/*.clrs" }
    ] } }] });

    const [precise, wide] = vscode.watched;

    assert.deepEqual([String(precise.pattern.base), precise.pattern.pattern, wide.pattern], ["file:///otra", "*.clrs", "**/*.clrs"]);
    precise.created.fire(createUri("file:///otra/a.clrs"));
    wide.deleted.fire(createUri("file:///p/b.clrs"));
    assert.deepEqual(servers[0].told.slice(2).map(([method, { changes }]) => [method, changes]), [
        ["workspace/didChangeWatchedFiles", [{ uri: "file:///otra/a.clrs", type: 1 }]],
        ["workspace/didChangeWatchedFiles", [{ uri: "file:///p/b.clrs", type: 3 }]]
    ]);
    server.dispose();
    assert.deepEqual(vscode.watched.map(({ isDisposed }) => isDisposed), [true, true]);
});

test("un fallo del servidor deja sin esa ayuda y queda en el registro; uno al cambiar un nombre se dice", async () => {
    const document = new TextDocument("a.clrs", "");
    const { vscode, server, servers, errors, viewState } = createEditor({ documents: [document] });
    const position = { line: 0, character: 0 };

    await server.start();
    servers[0].answers["textDocument/hover"] = new LanguageRequestError("Falló.", -32603);
    servers[0].answers["textDocument/completion"] = new LanguageRequestError("Ya no hace falta.", -32800);
    servers[0].answers["textDocument/prepareRename"] = new LanguageRequestError("«x» es de una biblioteca.", -32803);
    assert.equal(await vscode.ask("Hover", "provideHover", document, position), null);
    assert.equal(errors.length, 1);
    // Cancelar no es un fallo.
    assert.deepEqual(await vscode.ask("CompletionItem", "provideCompletionItems", document, position, undefined, { triggerKind: 0 }), []);
    await assert.rejects(vscode.ask("Rename", "prepareRename", document, position), { message: "«x» es de una biblioteca." });
    assert.equal(errors.length, 1);

    viewState.showInlayHints = false;
    const asked = servers[0].told.length;
    assert.deepEqual(await vscode.ask("InlayHints", "provideInlayHints", document, { start: position, end: position }), []);
    assert.equal(servers[0].told.length, asked);
});

// Lo que llega a VS Code -----------------------------------------------------------------------------------

const PROGRAM = `incluir "clrs.lib.std"
/*
#requisito
*/
Sumar(a, b)
    retornar a + b

Principal()
    total = Sumar(1, 2)
    escribir total
`;

/** La extensión con el SDK de verdad. */
async function openReal(t, documents) {
    const vscode = createVSCode(documents);
    const errors = [];
    const logger = { error: (...values) => errors.push(values) };
    const server = new LanguageServer({
        vscodeApi: vscode.api, sdk: createSdk(SDK).sdk, languageId: "clrs-es", logger,
        connect: (command, options) => new LanguageConnection(command, options)
    });
    const features = new LanguageFeatures({ vscodeApi: vscode.api, server, languageId: "clrs-es", viewState: { showInlayHints: true }, logger });

    t.after(() => { features.dispose(); server.dispose(); });
    await server.start();

    return { vscode, server, errors };
}

test("cada ayuda llega con la forma que espera VS Code", async t => {
    const document = new TextDocument("a.clrs", PROGRAM);
    const { vscode, server, errors } = await openReal(t, [document]);
    const at = (line, character) => ({ line, character });
    const everything = { start: at(0, 0), end: at(9, 0) };

    const items = await vscode.ask("CompletionItem", "provideCompletionItems", document, at(9, 0), undefined, { triggerKind: 0 });
    const sum = items.find(({ label }) => label === "Sumar");
    assert.deepEqual([sum.kind, sum.insertText.value, sum.command.command], [2, "Sumar(${1:a}, ${2:b})", "editor.action.triggerParameterHints"]);
    assert.equal(items.find(({ label }) => label === "mientras").kind, 13);
    // La firma va en la explicación. A la derecha del nombre sólo está la biblioteca que falta incluir.
    assert.match(sum.documentation.value, /^```clrs-es\nFunción Sumar\(a, b\) → Número\n```\n/u);
    assert.deepEqual([sum.detail, typeof sum.label], [undefined, "string"]);
    assert.equal(items.find(({ label }) => label === "Longitud").detail, undefined);
    assert.deepEqual(items.find(({ label }) => label.label === "Reservar").label, { label: "Reservar", description: "clrs.lib.mem" });

    const hover = await vscode.ask("Hover", "provideHover", document, at(8, 13));
    assert.equal(hover.contents.value,
        "```clrs-es\nFunción Sumar(a, b) → Número\n```\n\nDevuelve: **Número**.\n\nDefinición: función definida en este documento, línea 5, columna 1.");
    assert.deepEqual([hover.range.start, hover.range.end], [at(8, 12), at(8, 17)]);

    const help = await vscode.ask("SignatureHelp", "provideSignatureHelp", document, at(8, 21));
    const [{ label, parameters }] = help.signatures;

    // Cada parámetro llega por su lugar: buscar «n» encontraría la de «Función».
    assert.deepEqual([help.activeParameter, label, parameters.map(({ label: place }) => label.slice(...place))], [1, "Función Sumar(a, b) → Número", ["a", "b"]]);

    const hints = await vscode.ask("InlayHints", "provideInlayHints", document, everything);
    assert.deepEqual(hints.map(({ position, label, kind }) => [position.line, position.character, label, kind]), [[8, 18, "a:", 2], [8, 21, "b:", 2]]);

    const [declaration] = await vscode.ask("Definition", "provideDefinition", document, at(8, 13));
    assert.deepEqual([String(declaration.uri), declaration.range.start], ["file:///p/a.clrs", at(4, 0)]);
    assert.equal((await vscode.ask("Reference", "provideReferences", document, at(4, 1), { includeDeclaration: true })).length, 2);

    const symbols = await vscode.ask("DocumentSymbol", "provideDocumentSymbols", document);
    assert.deepEqual(symbols.map(({ name, kind, children }) => [name, kind, children.length > 0]), [["Sumar", 11, true], ["Principal", 11, true]]);

    const [caller] = await vscode.ask("CallHierarchy", "prepareCallHierarchy", document, at(4, 1));
    const [incoming] = await vscode.ask("CallHierarchy", "provideCallHierarchyIncomingCalls", caller);
    assert.deepEqual([caller.name, incoming.from.name, incoming.fromRanges[0].start], ["Sumar", "Principal", at(8, 12)]);
    const [outgoing] = await vscode.ask("CallHierarchy", "provideCallHierarchyOutgoingCalls", incoming.from);
    assert.equal(outgoing.to.name, "Sumar");

    assert.deepEqual((await vscode.ask("Rename", "prepareRename", document, at(8, 13))).placeholder, "Sumar");
    const { edits } = await vscode.ask("Rename", "provideRenameEdits", document, at(8, 13), "Combinar");
    assert.deepEqual(edits, [["file:///p/a.clrs", at(4, 0), "Combinar"], ["file:///p/a.clrs", at(8, 12), "Combinar"]]);
    await assert.rejects(vscode.ask("Rename", "provideRenameEdits", document, at(8, 13), "si"), /«si»/u);

    // Los del programa y los de los comentarios de requisitos, en una sola respuesta.
    const { tokens, legend } = await vscode.ask("DocumentSemanticTokens", "provideDocumentSemanticTokens", document);
    const colorsOf = line => tokens.filter(token => token[0] === line).map(([, start, length, type]) => [start, length, legend.types[type]]);
    assert.deepEqual(colorsOf(4), [[0, 5, "function"], [6, 1, "parameter"], [9, 1, "parameter"]]);
    assert.deepEqual(colorsOf(2), [[0, 10, "keyword"]]);

    assert.deepEqual([errors, server.capabilities.experimental.requests.includes("clrs/tests")], [[], true]);
});

test("los avisos traen sus correcciones, y el formato, sus cambios", async t => {
    const document = new TextDocument("a.clrs", "Principal()\n  x=Longitud([1])\n  escribir x\n");
    const { vscode, server } = await openReal(t, [document]);
    const published = Promise.withResolvers();

    server.onDidPublishDiagnostics(() => { setImmediate(published.resolve); });
    await published.promise;

    const [diagnostic] = vscode.diagnostics.get("file:///p/a.clrs");
    assert.deepEqual([diagnostic.severity, diagnostic.source, diagnostic.range.start], [0, "CLRS", { line: 1, character: 4 }]);

    const actions = await vscode.ask("CodeActions", "provideCodeActions", document, diagnostic.range, { diagnostics: [diagnostic] });
    const fix = actions.find(({ isPreferred }) => isPreferred);
    assert.deepEqual([fix.kind, fix.diagnostics, fix.edit.edits[0][2]], ["<quickfix>", [diagnostic], "incluir \"clrs.lib.std\"\n\n"]);

    const [edit] = await vscode.ask("DocumentFormattingEdit", "provideDocumentFormattingEdits", document, { tabSize: 4, insertSpaces: true });
    assert.equal(edit.newText, "Principal()\n    x = Longitud([1])\n    escribir x\n");
});
