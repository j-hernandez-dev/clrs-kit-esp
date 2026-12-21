import path from "node:path";
import { formatDeveloperError } from "../../src/api/shared/diagnostics.js";
import { sourcePathKey } from "../../src/api/host/language.js";

const INCLUDE_PREFIX = /^\s*incluir\s+"([^"\\]*)$/u;

/**
 * Las rutas de `incluir`: un enlace que abre el archivo incluido y el
 * autocompletado de carpetas y archivos `.clrs` mientras se escribe la ruta.
 */
export class CLRSIncludePathProvider {

    constructor({ vscodeApi, documentAnalysisService, languageId, developerLogger = console }) {
        this.vscode = vscodeApi;
        this.documentAnalysisService = documentAnalysisService;
        this.languageId = languageId;
        this.developerLogger = developerLogger;
        this.disposed = false;
    }

    /** Un enlace por inclusión cuyo archivo existe. */
    provideDocumentLinks(document) {
        if (!this.isSupported(document)) {
            return [];
        }

        try {
            const snapshot = this.documentAnalysisService.analyzeDocument(document);
            const linked = snapshot.linked;

            return (linked?.root?.includes ?? [])
                .filter(record => record.targetId != null)
                .map(record => {
                    const location = record.node.path.location;
                    const link = new this.vscode.DocumentLink(
                        // Sin las comillas.
                        new this.vscode.Range(
                            location.startLine - 1,
                            location.startColumn,
                            location.endLine - 1,
                            Math.max(location.endColumn - 1, location.startColumn)
                        ),
                        this.vscode.Uri.file(record.targetId)
                    );

                    link.tooltip = `Abrir ${linked.sourceName(record.targetId)}`;

                    return link;
                });
        } catch (error) {
            this.developerLogger.error?.(formatDeveloperError(error));
            return [];
        }
    }

    /**
     * Dentro de `incluir "…"`: los inicios de ruta y, después, las carpetas
     * y los archivos `.clrs` de la carpeta escrita.
     */
    async provideCompletionItems(document, position) {
        if (!this.isSupported(document) || document.uri?.scheme !== "file") {
            return [];
        }

        const line = document.lineAt(position.line).text.slice(0, position.character);
        const typed = INCLUDE_PREFIX.exec(line)?.[1];

        if (typed == null) {
            return [];
        }

        if (!/^(\.\.?\/|\/)/u.test(typed)) {
            return ["./", "../"]
                .filter(start => start.startsWith(typed))
                .map(start => this.createItem(start, position, typed.length, true));
        }

        const separator = typed.lastIndexOf("/");
        const folder = typed.slice(0, separator + 1);
        const partial = typed.slice(separator + 1);
        const documentPath = document.uri.fsPath;
        const directory = folder.startsWith("/")
            ? path.join(path.parse(documentPath).root, folder)
            : path.resolve(path.dirname(documentPath), folder);
        let entries;

        try {
            entries = await this.vscode.workspace.fs.readDirectory(this.vscode.Uri.file(directory));
        } catch {
            return [];
        }

        const own = sourcePathKey(documentPath);

        return entries
            .filter(([name, type]) =>
                name.startsWith(partial) &&
                ((type & this.vscode.FileType.Directory) !== 0 ||
                    (name.endsWith(".clrs") &&
                        sourcePathKey(path.join(directory, name)) !== own))
            )
            .map(([name, type]) => (type & this.vscode.FileType.Directory) !== 0
                ? this.createItem(name + "/", position, partial.length, true)
                : this.createItem(name, position, partial.length, false));
    }

    createItem(text, position, replaced, folder) {
        const item = new this.vscode.CompletionItem(
            text,
            folder ? this.vscode.CompletionItemKind.Folder : this.vscode.CompletionItemKind.File
        );

        item.range = new this.vscode.Range(
            position.line,
            position.character - replaced,
            position.line,
            position.character
        );

        // Al elegir una carpeta, se siguen ofreciendo sus archivos.
        if (folder) {
            item.command = { command: "editor.action.triggerSuggest", title: "Sugerir" };
        }

        return item;
    }

    isSupported(document) {
        return !this.disposed && document?.languageId === this.languageId;
    }

    dispose() {
        this.disposed = true;
    }
}
