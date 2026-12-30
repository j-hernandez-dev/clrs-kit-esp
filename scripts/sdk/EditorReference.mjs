import { createLanguageCapability } from "../../test/reference/composition/createLanguageCapability.js";
import { registerTestTags } from "../../test/reference/commands/TestTags.js";
import { DisposableStore } from "../../extension/application/DisposableStore.js";
import { CLRSTestTagProvider } from "../../test/reference/providers/TestTagProvider.js";
import { createCompilationServices } from "../../extension/composition/createExecutionCapability.js";
import { getRequirementTokens } from "../../src/api/host/requirements.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";

const LANGUAGE = "clrs-es";
/** Los que da `clrs lsp`, en su orden. */
const TOKEN_TYPES = ["function", "variable", "parameter", "type", "struct", "property", "method", "keyword", "operator", "enumMember"];
const TOKEN_MODIFIERS = ["declaration", "modification", "defaultLibrary"];

/** Lo que responde la extensión de la 3.0.0 en el editor, con la forma de LSP. VS Code es de mentira; lo demás, de verdad. */
export class ReferenceEditor {
    #providers = new Map();
    #documents;
    #messages = [];
    /** Si falló por dentro al responder: entonces el editor se queda sin esa ayuda. */
    hasFailed = false;

    /** @param {Record<string, string>} files por su ruta. Todos están abiertos */
    constructor(files) {
        this.#documents = new Map(Object.entries(files).map(([path, text]) => [path, new TextDocument(path, text)]));

        const vscode = this.#createApi();
        const lifecycle = new DisposableStore();
        const resolver = new MemorySourceResolver(files);
        const fail = () => { this.hasFailed = true; };
        const host = {
            vscode, performanceMonitor: null, developerLogger: { error: fail }, presenter: { info() {} },
            config: { languageId: LANGUAGE, maximumAnalysisSnapshots: 16, diagnosticsDebounceMs: 0, initialShowCost: false },
            createScope: () => lifecycle
        };
        const { compilationService } = createCompilationServices({ sourceResolver: resolver });

        this.language = createLanguageCapability(host, { compilationService, sourceResolver: resolver });
        registerTestTags({
            vscodeApi: vscode, lifecycle, languageId: LANGUAGE,
            provider: new CLRSTestTagProvider({ vscodeApi: vscode, languageId: LANGUAGE, developerLogger: host.developerLogger })
        });
    }

    /** Responde a una petición de LSP. Un error lleva sólo su mensaje. */
    async ask(method, params) {
        const document = this.#documents.get(pathOf(params.textDocument?.uri ?? params.item.uri));
        const position = params.position && new Position(params.position.line, params.position.character);
        const all = (kind, call) => Promise.all((this.#providers.get(kind) ?? []).map(provider => call(provider)));
        const first = async (kind, call) => (await all(kind, call)).find(answer => answer != null) ?? null;

        switch (method) {
            case "textDocument/publishDiagnostics": {
                const provider = this.language.providers.staticDiagnostics;

                await provider.refresh(document);

                return (this.diagnostics.get(document.uri.toString()) ?? []).map(toDiagnostic);
            }
            case "textDocument/completion":
                return (await all("CompletionItem", provider => provider.provideCompletionItems(document, position)))
                    .flat().map(toCompletion).sort((left, right) => compare(left.sortText ?? left.label, right.sortText ?? right.label));
            case "textDocument/hover": {
                const hover = await first("Hover", provider => provider.provideHover(document, position));

                return hover && { contents: { kind: "markdown", value: hover.contents.value }, range: toRange(hover.range) };
            }
            case "textDocument/signatureHelp":
                return toSignature(await first("SignatureHelp", provider => provider.provideSignatureHelp(document, position)));
            case "textDocument/inlayHint":
                return (await all("InlayHints", provider => provider.provideInlayHints(document, fromRange(params.range)))).flat().map(hint => ({
                    position: toPosition(hint.position), label: hint.label, kind: 2, tooltip: hint.tooltip, paddingRight: hint.paddingRight
                }));
            case "textDocument/semanticTokens/full":
                return { data: encodeTokens(await first("DocumentSemanticTokens", provider => provider.provideDocumentSemanticTokens(document)),
                    // Los comentarios de requisitos siguen siendo cosa de la extensión.
                    getRequirementTokens(document.text)) };
            case "textDocument/documentSymbol":
                return (await first("DocumentSymbol", provider => provider.provideDocumentSymbols(document))).map(toSymbol);
            case "textDocument/definition":
                return [await first("Definition", provider => provider.provideDefinition(document, position)) ?? []].flat().map(toLocation);
            case "textDocument/references":
                return withoutRepeated((await first("Reference", provider => provider.provideReferences(document, position, params.context))).map(toLocation));
            case "textDocument/documentLink":
                return (await all("DocumentLink", provider => provider.provideDocumentLinks(document))).flat().map(link => ({
                    range: toRange(link.range), target: link.target.toString(), tooltip: link.tooltip
                }));
            case "textDocument/formatting":
                return (await first("DocumentFormattingEdit", provider => provider.provideDocumentFormattingEdits(document, params.options))).map(toEdit);
            case "textDocument/prepareRename":
                return this.#answer(() => first("Rename", provider => provider.prepareRename(document, position)),
                    found => ({ range: toRange(found.range), placeholder: found.placeholder }));
            case "textDocument/rename":
                return this.#answer(() => first("Rename", provider => provider.provideRenameEdits(document, position, params.newName)),
                    edit => ({ edit: toWorkspaceEdit(edit), messages: this.#messages.splice(0) }));
            case "textDocument/codeAction":
                return (await all("CodeActions", provider => provider.provideCodeActions(document, fromRange(params.range), params.context)))
                    .flat().map(toAction);
            case "textDocument/prepareCallHierarchy": {
                const item = await first("CallHierarchy", provider => provider.prepareCallHierarchy(document, position));

                return item && [this.#calls(item)];
            }
            default:
                throw new Error(`Falta ${method}.`);
        }
    }

    /** Una función con quien la llama y a quién llama. */
    #calls(item) {
        const [provider] = this.#providers.get("CallHierarchy");
        const describe = (calls, end) => calls.map(call => ({ [end]: toCallItem(call[end]), fromRanges: call.fromRanges.map(toRange) }));

        return {
            item: toCallItem(item),
            incoming: describe(provider.provideCallHierarchyIncomingCalls(item), "from"),
            outgoing: describe(provider.provideCallHierarchyOutgoingCalls(item), "to")
        };
    }

    async #answer(ask, describe) {
        try {
            const found = await ask();

            return found && describe(found);
        } catch (error) {
            return { error: error.message };
        }
    }

    #createApi() {
        const nothing = () => ({ dispose() {} });
        const register = kind => (_selector, provider) => {
            this.#providers.set(kind, [...this.#providers.get(kind) ?? [], provider]);

            return { dispose() {} };
        };
        const kinds = ["CompletionItem", "Hover", "SignatureHelp", "InlayHints", "DocumentSemanticTokens", "DocumentSymbol", "Definition",
            "Reference", "DocumentLink", "DocumentFormattingEdit", "Rename", "CodeActions", "CallHierarchy"];

        this.diagnostics = new Map();

        return {
            Position, Range, Uri: { file: createUri }, MarkdownString, EventEmitter: class { event = nothing; fire() {} dispose() {} },
            CompletionItem: class { constructor(label, kind) { Object.assign(this, { label, kind }); } },
            CompletionItemKind: { Method: 2, Function: 3, Field: 5, Variable: 6, Module: 9, Value: 12, Keyword: 14, File: 17, Folder: 19, Struct: 22, TypeParameter: 25 },
            SnippetString: class { constructor(value) { this.value = value; } },
            TextEdit: class {
                constructor(range, newText) { Object.assign(this, { range, newText }); }
                static replace(range, newText) { return { range, newText }; }
            },
            Hover: class { constructor(contents, range) { Object.assign(this, { contents, range }); } },
            SignatureHelp: class {},
            SignatureInformation: class { constructor(label, documentation) { Object.assign(this, { label, documentation }); } },
            ParameterInformation: class { constructor(label, documentation) { Object.assign(this, { label, documentation }); } },
            InlayHint: class { constructor(position, label, kind) { Object.assign(this, { position, label, kind }); } },
            InlayHintKind: { Type: 1, Parameter: 2 },
            SemanticTokensLegend: class { constructor(types, modifiers) { Object.assign(this, { types, modifiers }); } },
            SemanticTokensBuilder: class {
                tokens = [];
                constructor(legend) { this.legend = legend; }
                push(...token) { this.tokens.push(token); }
                build() { return this; }
            },
            DocumentSymbol: class {
                constructor(name, detail, kind, range, selectionRange) { Object.assign(this, { name, detail, kind, range, selectionRange }); }
            },
            SymbolKind: { Module: 2, Method: 6, Field: 8, Function: 12, Variable: 13, Struct: 23, TypeParameter: 26 },
            Location: class { constructor(uri, range) { Object.assign(this, { uri, range }); } },
            DocumentLink: class { constructor(range, target) { Object.assign(this, { range, target }); } },
            WorkspaceEdit: class { edits = []; replace(uri, range, newText) { this.edits.push({ uri, range, newText }); } },
            CodeAction: class { constructor(title, kind) { Object.assign(this, { title, kind }); } },
            CodeActionKind: { QuickFix: "quickfix" },
            CallHierarchyItem: class {
                constructor(kind, name, detail, uri, range, selectionRange) { Object.assign(this, { kind, name, detail, uri, range, selectionRange }); }
            },
            CallHierarchyIncomingCall: class { constructor(from, fromRanges) { Object.assign(this, { from, fromRanges }); } },
            CallHierarchyOutgoingCall: class { constructor(to, fromRanges) { Object.assign(this, { to, fromRanges }); } },
            Diagnostic: class { constructor(range, message, severity) { Object.assign(this, { range, message, severity }); } },
            DiagnosticSeverity: { Error: 1, Warning: 2, Information: 3, Hint: 4 },
            DiagnosticTag: { Unnecessary: 1 },
            DiagnosticRelatedInformation: class { constructor(location, message) { Object.assign(this, { location, message }); } },
            ThemeColor: class {}, DecorationRangeBehavior: {}, FileType: { File: 1, Directory: 2 }, RelativePattern: class {},
            commands: { registerCommand: nothing, executeCommand() {} },
            window: {
                visibleTextEditors: [], createTextEditorDecorationType: nothing, onDidChangeVisibleTextEditors: nothing,
                onDidChangeActiveTextEditor: nothing, setStatusBarMessage: message => { this.#messages.push(message); }
            },
            workspace: {
                textDocuments: [], onDidOpenTextDocument: nothing, onDidChangeTextDocument: nothing, onDidSaveTextDocument: nothing,
                onDidCloseTextDocument: nothing, createFileSystemWatcher: () => ({ onDidChange: nothing, onDidCreate: nothing, onDidDelete: nothing, dispose() {} }),
                fs: { readDirectory: async () => [] }
            },
            languages: {
                ...Object.fromEntries(kinds.map(kind => [`register${kind}Provider`, register(kind)])), registerCodeLensProvider: nothing,
                createDiagnosticCollection: () => ({
                    set: (uri, items) => { this.diagnostics.set(uri.toString(), items); }, delete() {}, clear() {}, dispose() {}
                })
            }
        };
    }
}

/** Como las escribe VS Code: `file:///c%3A/p/a.clrs`. */
export const uriOf = path => `file://${path.replace(/^([A-Z]):/u, (_all, drive) => `/${drive.toLowerCase()}%3A`)}`;
const pathOf = uri => decodeURIComponent(uri.slice("file://".length)).replace(/^\/([a-z]):/u, (_all, drive) => `${drive.toUpperCase()}:`);

class Position { constructor(line, character) { Object.assign(this, { line, character }); } }

class Range {
    constructor(start, end, endLine, endCharacter) {
        [this.start, this.end] = typeof start === "object" ? [start, end] : [new Position(start, end), new Position(endLine, endCharacter)];
    }
}

class MarkdownString {
    constructor(value = "") { this.value = value; }
    appendCodeblock(code, language) { this.value += `\`\`\`${language}\n${code}\n\`\`\`\n`; }
    appendMarkdown(text) { this.value += text; }
}

class TextDocument {
    languageId = LANGUAGE;
    version = 1;
    isClosed = false;
    #starts = [0];

    constructor(path, text) {
        this.uri = createUri(path);
        this.text = text;
        for (const { index, 0: end } of text.matchAll(/\r\n|\r|\n/gu)) { this.#starts.push(index + end.length); }
    }

    get lineCount() { return this.#starts.length; }
    getText() { return this.text; }
    lineAt(line) { return { text: this.text.slice(this.#starts[line], this.#starts[line + 1]).replace(/[\r\n]+$/u, "") }; }
    offsetAt({ line, character }) { return this.#starts[line] + Math.min(character, this.lineAt(line).text.length); }

    positionAt(offset) {
        const line = this.#starts.findLastIndex(start => start <= offset);

        return new Position(line, offset - this.#starts[line]);
    }
}

function createUri(path) {
    return { scheme: "file", fsPath: path, toString: () => uriOf(path) };
}

const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0;
const toPosition = ({ line, character }) => ({ line, character });
const toRange = ({ start, end }) => ({ start: toPosition(start), end: toPosition(end) });
const fromRange = ({ start, end }) => new Range(start.line, start.character, end.line, end.character);
const toEdit = ({ range, newText }) => ({ range: toRange(range), newText });
const toLocation = ({ uri, range }) => ({ uri: uri.toString(), range: toRange(range) });
const toMarkdown = ({ value }) => ({ kind: "markdown", value });
const withoutRepeated = items => [...new Map(items.map(item => [JSON.stringify(item), item])).values()];
const toCallItem = ({ name, kind, detail, uri, range, selectionRange }) =>
    ({ name, kind, detail, uri: uri.toString(), range: toRange(range), selectionRange: toRange(selectionRange) });

function toDiagnostic({ range, message, severity, code, source, tags, relatedInformation }) {
    return {
        range: toRange(range), severity, code, source, message, ...(tags && { tags }),
        ...(relatedInformation && {
            relatedInformation: relatedInformation.map(({ location, message: text }) => ({ location: toLocation(location), message: text }))
        })
    };
}

/** Las órdenes propias de VS Code, como volver a sugerir, son cosa de la extensión. */
function toCompletion({ label, kind, detail, documentation, sortText, insertText, range, additionalTextEdits }) {
    const isSnippet = typeof insertText === "object";

    return {
        label: label.label ?? label, ...(label.description && { labelDetails: { description: label.description } }), kind,
        ...(detail && { detail }), ...(documentation && { documentation: toMarkdown(documentation) }), ...(sortText && { sortText }),
        ...(isSnippet && { insertText: insertText.value, insertTextFormat: 2 }),
        ...(range && { textEdit: { range: toRange(range), newText: isSnippet ? insertText.value : insertText ?? label.label ?? label } }),
        ...(additionalTextEdits && { additionalTextEdits: additionalTextEdits.map(toEdit) })
    };
}

function toSignature(help) {
    return help && {
        signatures: help.signatures.map(({ label, documentation, parameters }) => ({
            label, documentation: toMarkdown(documentation),
            parameters: parameters.map(parameter => ({ label: parameter.label, documentation: toMarkdown(parameter.documentation) }))
        })),
        activeSignature: help.activeSignature, activeParameter: help.activeParameter
    };
}

function toSymbol({ name, detail, kind, range, selectionRange, children }) {
    return { name, detail, kind, range: toRange(range), selectionRange: toRange(selectionRange), children: children.map(toSymbol) };
}

function toWorkspaceEdit({ edits }) {
    const changes = {};

    for (const { uri, range, newText } of edits) { (changes[uri.toString()] ??= []).push(toEdit({ range, newText })); }

    return { changes };
}

function toAction({ title, kind, diagnostics, isPreferred, edit, command }) {
    return {
        title, kind, diagnostics, isPreferred, ...(edit && { edit: toWorkspaceEdit(edit) }),
        ...(command && { command: { title: command.title, command: command.command, arguments: command.arguments } })
    };
}

/** Cada uno, respecto del anterior. */
function encodeTokens({ tokens, legend }, excluded) {
    const places = new Set(excluded.map(({ location }) => `${location.startLine - 1}:${location.startColumn - 1}`));
    const data = [];
    let [lastLine, lastStart] = [0, 0];

    for (const [line, start, length, type, modifiers] of tokens.filter(([line, start]) => !places.has(`${line}:${start}`)).toSorted((left, right) => left[0] - right[0] || left[1] - right[1])) {
        const mask = legend.modifiers.reduce((sum, name, index) => sum | (modifiers >> index & 1) << TOKEN_MODIFIERS.indexOf(name), 0);

        data.push(line - lastLine, line === lastLine ? start - lastStart : start, length, TOKEN_TYPES.indexOf(legend.types[type]), mask);
        [lastLine, lastStart] = [line, start];
    }

    return data;
}
