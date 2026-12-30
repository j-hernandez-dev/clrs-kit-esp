import { getRequirementTokens, REQUIREMENT_TOKEN_TYPES } from "../../src/api/host/requirements.js";
import { DisposableStore } from "../application/DisposableStore.js";
import { LanguageRequestError } from "../sdk/LanguageConnection.js";
import { LanguageShapes, toProtocolPosition, toProtocolRange } from "./LanguageShapes.js";

/**
 * Las ayudas del editor que da `clrs lsp`.
 *
 * Se registran al conectarse y se retiran al perder la conexión: así VS Code vuelve a pedir lo que
 * enseña de los programas abiertos cuando se instala o se actualiza CLRS SDK.
 */
export class LanguageFeatures {
    #vscode;
    #server;
    #languageId;
    #viewState;
    #logger;
    #shapes;
    #registered = null;
    #diagnostics;
    #hintsChanged;
    #colorsChanged;
    /** Lo que dura tanto como la extensión. */
    #resources = new DisposableStore();
    /** La versión de cada documento de la que se publicaron problemas por última vez. */
    #published = new WeakMap();

    /**
     * @param {{
     *   vscodeApi: any, server: import("./LanguageServer.js").LanguageServer, languageId: string,
     *   viewState: { showInlayHints: boolean }, logger?: any
     * }} options
     */
    constructor({ vscodeApi, server, languageId, viewState, logger = console }) {
        this.#vscode = vscodeApi;
        this.#server = server;
        this.#languageId = languageId;
        this.#viewState = viewState;
        this.#logger = logger;
        this.#shapes = new LanguageShapes(vscodeApi);
        this.#diagnostics = vscodeApi.languages.createDiagnosticCollection("clrs");
        this.#hintsChanged = new vscodeApi.EventEmitter();
        this.#colorsChanged = new vscodeApi.EventEmitter();
        this.#resources.add(
            this.#diagnostics, this.#hintsChanged, this.#colorsChanged,
            server.onDidConnect(capabilities => { this.#register(capabilities); }),
            server.onDidDisconnect(() => { this.#withdraw(); }),
            server.onDidPublishDiagnostics((document, diagnostics) => { this.#publish(document, diagnostics); })
        );
    }

    refreshInlayHints() {
        this.#hintsChanged.fire();
    }

    dispose() {
        this.#withdraw();
        this.#resources.dispose();
    }

    #publish(document, diagnostics) {
        if (diagnostics.length === 0) {
            this.#diagnostics.delete(document.uri);
        } else {
            this.#diagnostics.set(document.uri, diagnostics.map(diagnostic => this.#shapes.diagnostic(diagnostic)));
        }

        // El mismo texto, analizado otra vez: cambió un archivo que incluye, y con él sus nombres.
        if (this.#published.get(document) === document.version) {
            this.#hintsChanged.fire();
            this.#colorsChanged.fire();
        }
        this.#published.set(document, document.version);
    }

    #withdraw() {
        this.#registered?.dispose();
        this.#registered = null;
        this.#diagnostics.clear();
    }

    #register({ completionProvider, signatureHelpProvider, semanticTokensProvider }) {
        const { CodeActionKind, languages } = this.#vscode;
        const selector = { language: this.#languageId };
        const shapes = this.#shapes;
        const list = (method, shape, describe) => async (document, ...rest) => {
            const { params, token } = describe(...rest);

            return (await this.#ask(document, method, params, token))?.map(item => shape.call(shapes, item)) ?? [];
        };
        const one = (method, shape) => async (document, position, token) => {
            const found = await this.#ask(document, method, { position: toProtocolPosition(position) }, token);

            return found == null ? null : shape.call(shapes, found);
        };
        const nothing = token => ({ params: {}, token });
        const provideLocations = (method, describe) => list(method, shapes.location, describe);

        this.#registered = new DisposableStore();
        this.#registered.add(
            languages.registerCompletionItemProvider(selector, {
                provideCompletionItems: list("textDocument/completion", shapes.completion, (position, token, context) => ({
                    params: {
                        position: toProtocolPosition(position),
                        // Los números de VS Code empiezan en cero.
                        context: { triggerKind: context.triggerKind + 1, triggerCharacter: context.triggerCharacter }
                    },
                    token
                }))
            }, ...completionProvider.triggerCharacters),
            languages.registerHoverProvider(selector, { provideHover: one("textDocument/hover", shapes.hover) }),
            languages.registerSignatureHelpProvider(selector, {
                provideSignatureHelp: one("textDocument/signatureHelp", shapes.signatureHelp)
            }, ...signatureHelpProvider.triggerCharacters),
            languages.registerInlayHintsProvider(selector, {
                onDidChangeInlayHints: this.#hintsChanged.event,
                provideInlayHints: async (document, range, token) => this.#viewState.showInlayHints
                    ? list("textDocument/inlayHint", shapes.inlayHint, () => ({ params: { range: toProtocolRange(range) }, token }))(document)
                    : []
            }),
            this.#registerColors(selector, semanticTokensProvider.legend),
            languages.registerDocumentSymbolProvider(selector, {
                provideDocumentSymbols: list("textDocument/documentSymbol", shapes.symbol, nothing)
            }),
            languages.registerDefinitionProvider(selector, {
                provideDefinition: provideLocations("textDocument/definition", (position, token) =>
                    ({ params: { position: toProtocolPosition(position) }, token }))
            }),
            languages.registerReferenceProvider(selector, {
                provideReferences: provideLocations("textDocument/references", (position, context, token) => ({
                    params: { position: toProtocolPosition(position), context: { includeDeclaration: context.includeDeclaration } }, token
                }))
            }),
            languages.registerDocumentLinkProvider(selector, {
                provideDocumentLinks: list("textDocument/documentLink", shapes.link, nothing)
            }),
            languages.registerDocumentFormattingEditProvider(selector, {
                provideDocumentFormattingEdits: list("textDocument/formatting", shapes.edit, ({ tabSize, insertSpaces }, token) =>
                    ({ params: { options: { tabSize, insertSpaces } }, token }))
            }),
            languages.registerRenameProvider(selector, this.#createRenameProvider()),
            languages.registerCodeActionsProvider(selector, {
                provideCodeActions: async (document, range, { diagnostics }, token) => {
                    const own = diagnostics.map(diagnostic => shapes.toProtocolDiagnostic(diagnostic));
                    const found = await this.#ask(document, "textDocument/codeAction",
                        { range: toProtocolRange(range), context: { diagnostics: own } }, token);

                    return found?.map(action => shapes.codeAction(action, diagnostics)) ?? [];
                }
            }, { providedCodeActionKinds: [CodeActionKind.QuickFix] }),
            languages.registerCallHierarchyProvider(selector, this.#createCallHierarchyProvider())
        );
    }

    /**
     * Pregunta por un documento.
     *
     * @returns {Promise<any>} null si no hay respuesta. Un fallo queda en el registro; el editor sigue sin esa ayuda.
     */
    async #ask(document, method, params, token) {
        try {
            return await this.#server.request(method, { textDocument: { uri: document.uri.toString() }, ...params }, token);
        } catch (error) {
            this.#report(error);

            return null;
        }
    }

    #report(error) {
        if (!(error instanceof LanguageRequestError && error.isCancelled)) {
            this.#logger.error("Error answering a CLRS language request:", error);
        }
    }

    /**
     * Los colores según lo que es cada nombre. VS Code sólo pregunta a uno, así que éste reúne los
     * del programa, que da el servidor, y los de los comentarios de requisitos, que son de la extensión.
     */
    #registerColors(selector, { tokenTypes, tokenModifiers }) {
        const { SemanticTokensBuilder, SemanticTokensLegend, languages } = this.#vscode;
        const types = [...new Set([...tokenTypes, ...REQUIREMENT_TOKEN_TYPES])];
        const legend = new SemanticTokensLegend(types, tokenModifiers);

        return languages.registerDocumentSemanticTokensProvider(selector, {
            onDidChangeSemanticTokens: this.#colorsChanged.event,
            provideDocumentSemanticTokens: async (document, token) => {
                const text = document.getText();
                const found = await this.#ask(document, "textDocument/semanticTokens/full", {}, token);

                // VS Code conserva los que tenía.
                if (found == null) { return null; }

                const builder = new SemanticTokensBuilder(legend);

                for (const color of readColors(found.data)) { builder.push(...color); }
                for (const { type, location: { startLine, startColumn, endColumn } } of getRequirementTokens(text)) {
                    builder.push(startLine - 1, startColumn - 1, endColumn - startColumn + 1, types.indexOf(type), 0);
                }

                return builder.build();
            }
        }, legend);
    }

    /** VS Code enseña el mensaje del error: por qué no se puede cambiar ese nombre. */
    #createRenameProvider() {
        const ask = async (document, method, position, token, params = {}) => {
            try {
                return await this.#server.request(method, {
                    textDocument: { uri: document.uri.toString() }, position: toProtocolPosition(position), ...params
                }, token);
            } catch (error) {
                if (error instanceof LanguageRequestError) { throw new Error(error.message, { cause: error }); }
                throw error;
            }
        };

        return {
            prepareRename: async (document, position, token) => {
                const { range, placeholder } = await ask(document, "textDocument/prepareRename", position, token);

                return { range: this.#shapes.range(range), placeholder };
            },
            provideRenameEdits: async (document, position, newName, token) =>
                this.#shapes.workspaceEdit(await ask(document, "textDocument/rename", position, token, { newName }))
        };
    }

    #createCallHierarchyProvider() {
        const shapes = this.#shapes;
        const askCalls = (method, shape) => async ({ sent }, token) => {
            try {
                return (await this.#server.request(method, { item: sent }, token)).map(call => shape.call(shapes, call));
            } catch (error) {
                this.#report(error);

                return [];
            }
        };

        return {
            prepareCallHierarchy: async (document, position, token) => {
                const found = await this.#ask(document, "textDocument/prepareCallHierarchy", { position: toProtocolPosition(position) }, token);

                return found?.map(item => shapes.callItem(item)) ?? null;
            },
            provideCallHierarchyIncomingCalls: askCalls("callHierarchy/incomingCalls", shapes.incomingCall),
            provideCallHierarchyOutgoingCalls: askCalls("callHierarchy/outgoingCalls", shapes.outgoingCall)
        };
    }
}

/** Cada uno llega respecto del anterior: aquí, línea, columna, longitud, clase y rasgos. */
function* readColors(data) {
    let line = 0;
    let character = 0;

    for (let index = 0; index < data.length; index += 5) {
        const [lines, characters, length, type, traits] = data.slice(index, index + 5);

        character = lines === 0 ? character + characters : characters;
        line += lines;
        yield [line, character, length, type, traits];
    }
}
