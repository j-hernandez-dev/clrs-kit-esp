import { requireObject } from "../../../src/api/shared/application.js";
import { formatDeveloperError } from "../../../src/api/shared/diagnostics.js";
import { getTestTagCompletions, getTestTagHover } from "../../../src/api/host/testing.js";
import { createVSCodeOffsetRange, createVSCodeRange } from "../../../extension/adapters/VSCodeLocations.js";

/** El símbolo de `@etiquetas`, y lo que precede a una etiqueta. */
export const TEST_TAG_TRIGGER_CHARACTERS = Object.freeze(["@", " ", ","]);

/** Adapta la ayuda de `@etiquetas` a la API de VS Code. */
export class CLRSTestTagProvider {

    constructor({ vscodeApi, languageId, developerLogger = console }) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.languageId = languageId;
        this.developerLogger = developerLogger;
    }

    provideCompletionItems(document, position) {
        return this.#provide(document, [], () =>
            getTestTagCompletions({
                sourceCode: document.getText(),
                sourcePath: document.uri.scheme === "file" ? document.uri.fsPath : null
            }, document.offsetAt(position)).map((item, index) => this.#createCompletion(document, item, index)));
    }

    provideHover(document, position) {
        return this.#provide(document, null, () => {
            const hover = getTestTagHover(document.getText(), { line: position.line + 1, column: position.character + 1 });

            return hover == null ? null : new this.vscode.Hover(
                new this.vscode.MarkdownString(`**${hover.title}**\n\n${hover.documentation}`),
                createVSCodeRange(this.vscode, document, hover.location)
            );
        });
    }

    #provide(document, fallback, provide) {
        if (document?.languageId !== this.languageId) {
            return fallback;
        }

        try {
            return provide();
        } catch (error) {
            this.developerLogger.error(formatDeveloperError(error));
            return fallback;
        }
    }

    #createCompletion(document, completion, index) {
        const { CompletionItem, CompletionItemKind, MarkdownString } = this.vscode;
        const item = new CompletionItem(completion.label,
            completion.kind === "label" ? CompletionItemKind.Keyword : CompletionItemKind.Value);

        item.documentation = new MarkdownString(completion.documentation);
        item.insertText = completion.insertText;
        item.range = createVSCodeOffsetRange(this.vscode, document, completion.startOffset, completion.endOffset);
        item.sortText = `0-${String(index).padStart(4, "0")}`;

        if (completion.suggestNext) {
            // Escribir el espacio muestra enseguida las etiquetas.
            item.command = { command: "type", title: "Continuar", arguments: [{ text: " " }] };
        }

        return item;
    }
}
