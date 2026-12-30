import { requireObject, requirePort } from "../../../src/api/shared/application.js";
import { LanguageCompletionKind } from "../../../src/api/host/language.js";
import { createVSCodeOffsetRange, createVSCodeRange, toLanguagePosition } from "../../../extension/adapters/VSCodeLocations.js";
import { DocumentProvider } from "./DocumentProvider.js";

/** Adapta las sugerencias, las ayudas y las indicaciones a la API de VS Code. */
export class CLRSLanguageIntelligenceProvider extends DocumentProvider {

    constructor(options = {}) {
        super(options);
        this.intelligenceService = requirePort(options.intelligenceService, "languageIntelligenceService", [
            "getCompletions", "getHover", "getSignatureHelp", "getInlayHints"
        ]);
        this.viewState = requireObject(options.viewState, "viewState");
        this.inlayHintsEmitter = new this.vscode.EventEmitter();
        this.onDidChangeInlayHints = this.inlayHintsEmitter.event;
    }

    provideCompletionItems(document, position) {
        return this.respond(document, [], snapshot => this.intelligenceService
            .getCompletions(createRequest(document, snapshot, position))
            .map(item => this.createCompletionItem(item, document)));
    }

    provideHover(document, position) {
        return this.respond(document, null, snapshot => {
            const hover = this.intelligenceService.getHover(createRequest(document, snapshot, position));

            if (hover == null) {
                return null;
            }

            const contents = new this.vscode.MarkdownString();

            contents.appendCodeblock(hover.signature, this.languageId);
            contents.appendMarkdown(`\n${hover.documentation}`);

            return new this.vscode.Hover(contents, createVSCodeRange(this.vscode, document, hover.location));
        });
    }

    provideSignatureHelp(document, position) {
        return this.respond(document, null, snapshot => {
            const help = this.intelligenceService.getSignatureHelp(createRequest(document, snapshot, position));

            return help == null ? null : this.createSignatureHelp(help);
        });
    }

    refreshInlayHints() {
        this.inlayHintsEmitter.fire();
    }

    provideInlayHints(document, range) {
        return this.viewState.showInlayHints
            ? this.respond(document, [], snapshot => this.intelligenceService
                .getInlayHints({
                    sourceCode: document.getText(),
                    snapshot,
                    range: range?.start == null || range.end == null
                        ? null
                        : { start: toLanguagePosition(range.start), end: toLanguagePosition(range.end) }
                })
                .map(hint => this.createInlayHint(hint)))
            : [];
    }

    createCompletionItem(completion, document) {
        const { includeEdit } = completion;
        const item = new this.vscode.CompletionItem(
            // La biblioteca que se incluirá se ve junto al nombre.
            includeEdit == null ? completion.label : { label: completion.label, description: completion.library },
            getCompletionItemKind(this.vscode, completion.kind)
        );

        item.detail = completion.detail;
        item.documentation = new this.vscode.MarkdownString(completion.documentation);
        item.sortText = `${completion.priority}-${completion.label}`;

        if (includeEdit != null) {
            item.additionalTextEdits = [new this.vscode.TextEdit(
                createVSCodeOffsetRange(this.vscode, document, includeEdit.startOffset, includeEdit.endOffset),
                includeEdit.newText
            )];
        }

        if ([LanguageCompletionKind.FUNCTION, LanguageCompletionKind.METHOD].includes(completion.kind) && !completion.insertAsReference) {
            item.insertText = new this.vscode.SnippetString(createFunctionSnippet(completion));
            item.command = { command: "editor.action.triggerParameterHints", title: "Mostrar ayuda de parámetros" };
        }

        return item;
    }

    createSignatureHelp(help) {
        const { MarkdownString, ParameterInformation, SignatureHelp, SignatureInformation } = this.vscode;
        const result = new SignatureHelp();
        const information = new SignatureInformation(help.label, new MarkdownString(help.documentation));

        information.parameters = help.parameters.map(({ label, documentation }) =>
            new ParameterInformation(label, new MarkdownString(documentation)));
        result.signatures = [information];
        result.activeSignature = 0;
        result.activeParameter = help.activeParameter;

        return result;
    }

    createInlayHint({ position, label, parameterName, functionName }) {
        const item = new this.vscode.InlayHint(
            new this.vscode.Position(position.line - 1, position.column - 1),
            label,
            this.vscode.InlayHintKind.Parameter
        );

        item.paddingRight = true;
        item.tooltip = `Parámetro «${parameterName}» de ${functionName}.`;

        return item;
    }

    dispose() {
        super.dispose();
        this.inlayHintsEmitter.dispose();
    }
}

function createRequest(document, snapshot, position) {
    return { sourceCode: document.getText(), snapshot, position: toLanguagePosition(position) };
}

function getCompletionItemKind({ CompletionItemKind }, kind) {
    switch (kind) {
        case LanguageCompletionKind.FUNCTION:
            return CompletionItemKind.Function;
        case LanguageCompletionKind.PARAMETER:
            return CompletionItemKind.TypeParameter;
        case LanguageCompletionKind.TYPE:
        case LanguageCompletionKind.STRUCTURE:
            return CompletionItemKind.Struct;
        case LanguageCompletionKind.FIELD:
            return CompletionItemKind.Field;
        case LanguageCompletionKind.METHOD:
            return CompletionItemKind.Method;
        case LanguageCompletionKind.KEYWORD:
            return CompletionItemKind.Keyword;
        default:
            return CompletionItemKind.Variable;
    }
}

function createFunctionSnippet({ label, parameters }) {
    const places = parameters.map((parameter, index) => `\${${index + 1}:${parameter.replaceAll("[]", "")}}`);

    return `${label}(${places.join(", ")})`;
}
