import { requirePort } from "../../../src/api/shared/application.js";
import { DocumentProvider } from "./DocumentProvider.js";

/** Adapta el formateador de CLRS a DocumentFormattingEditProvider. */
export class CLRSDocumentFormattingProvider extends DocumentProvider {

    constructor(options = {}) {
        super(options);
        this.formatter = requirePort(options.formatter, "formatter", ["format"]);
    }

    provideDocumentFormattingEdits(document, formattingOptions, cancellationToken) {
        if (cancellationToken?.isCancellationRequested) {
            return [];
        }

        return this.respond(document, [], ({ ast }) => {
            // Sin un AST completo no existe suficiente información para
            // reconstruir de forma segura los bloques por indentación.
            if (ast == null) {
                return [];
            }

            const sourceCode = document.getText();
            const formatted = this.formatter.format(sourceCode, {
                ast,
                tabSize: formattingOptions?.tabSize,
                insertSpaces: formattingOptions?.insertSpaces
            });

            return formatted === sourceCode ? [] : [this.vscode.TextEdit.replace(
                new this.vscode.Range(document.positionAt(0), document.positionAt(sourceCode.length)),
                formatted
            )];
        });
    }
}
