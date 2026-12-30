import path from "node:path";
import { formatDeveloperError } from "../../../src/api/shared/diagnostics.js";
import {
    canonicalSource, relativeSourcePath, resolveIncludedSource, scanIncludeHeader, sourceDirectory, sourcePathKey
} from "../../../src/api/host/language.js";
import { LIBRARY_MODULE_HELP, LIBRARY_MODULE_NAMES } from "../../../src/api/shared/standard-library.js";
import { createVSCodeOffsetRange } from "../../../extension/adapters/VSCodeLocations.js";

const INCLUDE_PREFIX = /^\s*incluir\s+"([^"\\]*)$/u;

/**
 * Las rutas de `incluir`: un enlace que abre el archivo incluido y el
 * autocompletado de bibliotecas, carpetas y archivos `.clrs` mientras se
 * escribe la ruta. Salen de la cabecera, aunque el resto tenga errores.
 */
export class CLRSIncludePathProvider {

    constructor({ vscodeApi, sourceResolver, languageId, developerLogger = console }) {
        this.vscode = vscodeApi;
        this.sourceResolver = sourceResolver;
        this.languageId = languageId;
        this.developerLogger = developerLogger;
        this.disposed = false;
    }

    /** Un enlace por inclusión cuyo archivo existe. */
    provideDocumentLinks(document) {
        if (!this.isSupported(document) || document.uri?.scheme !== "file") {
            return [];
        }

        const documentPath = document.uri.fsPath;

        try {
            const directory = sourceDirectory(canonicalSource(this.sourceResolver, documentPath));

            return scanIncludeHeader(document.getText()).flatMap(include => {
                const target = resolveIncludedSource(this.sourceResolver, documentPath, include.path);

                if (target == null) {
                    return [];
                }

                // Sin las comillas.
                const end = include.endOffset - 1;
                const link = new this.vscode.DocumentLink(
                    createVSCodeOffsetRange(this.vscode, document, end - include.path.length, end),
                    this.vscode.Uri.file(target)
                );

                link.tooltip = `Abrir ${relativeSourcePath(directory, target)}`;

                return [link];
            });
        } catch (error) {
            this.developerLogger.error?.(formatDeveloperError(error));
            return [];
        }
    }

    /**
     * Dentro de `incluir "…"`: las bibliotecas y los inicios de ruta y,
     * después, las carpetas y los archivos `.clrs` de la carpeta escrita. Un
     * documento sin guardar solo puede incluir bibliotecas.
     */
    async provideCompletionItems(document, position) {
        if (!this.isSupported(document)) {
            return [];
        }

        const line = document.lineAt(position.line).text;
        const typed = INCLUDE_PREFIX.exec(line.slice(0, position.character))?.[1];

        if (typed == null) {
            return [];
        }

        const rest = line.slice(position.character);
        const saved = document.uri?.scheme === "file";

        if (!/^(\.\.?\/|\/)/u.test(typed)) {
            const starts = saved ? ["./", "../"] : [];

            return [
                ...starts
                    .filter(start => start.startsWith(typed))
                    .map(start => this.createItem(start, position, typed, rest)),
                ...this.createLibraryItems(document, position, typed, rest)
            ];
        }

        if (!saved) {
            return [];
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

        const isDirectory = type => (type & this.vscode.FileType.Directory) !== 0;
        const own = sourcePathKey(documentPath);

        return entries
            .filter(([name, type]) =>
                name.startsWith(partial) &&
                (isDirectory(type) ||
                    (name.endsWith(".clrs") &&
                        sourcePathKey(path.join(directory, name)) !== own))
            )
            .map(([name, type]) => this.createItem(isDirectory(type) ? `${name}/` : name, position, partial, rest));
    }

    /** Las bibliotecas que la cabecera todavía no incluye. */
    createLibraryItems(document, position, typed, rest) {
        const included = new Set(
            scanIncludeHeader(document.getText()).map(include => include.path)
        );

        return LIBRARY_MODULE_NAMES
            .filter(library =>
                library.startsWith(typed) &&
                (library === typed || !included.has(library)))
            .map(library => {
                const item = this.createReplacement(
                    library, this.vscode.CompletionItemKind.Module, position, typed.length, /^[^"]*/u.exec(rest)[0].length);

                item.documentation = new this.vscode.MarkdownString(LIBRARY_MODULE_HELP[library]);

                return item;
            });
    }

    /** Una carpeta o un archivo: ocupa el lugar del que ya esté escrito en esa parte de la ruta. */
    createItem(text, position, typed, rest) {
        const isFolder = text.endsWith("/");
        const item = this.createReplacement(
            text,
            isFolder ? this.vscode.CompletionItemKind.Folder : this.vscode.CompletionItemKind.File,
            position,
            typed.length,
            (isFolder ? /^[^"/]*\/?/u : /^[^"/]*/u).exec(rest)[0].length
        );

        // Al elegir una carpeta, se siguen ofreciendo sus archivos.
        if (isFolder) {
            item.command = { command: "editor.action.triggerSuggest", title: "Sugerir" };
        }

        return item;
    }

    createReplacement(text, kind, position, before, after) {
        const item = new this.vscode.CompletionItem(text, kind);

        item.range = new this.vscode.Range(
            position.line,
            position.character - before,
            position.line,
            position.character + after
        );

        return item;
    }

    isSupported(document) {
        return !this.disposed && document?.languageId === this.languageId;
    }

    dispose() {
        this.disposed = true;
    }
}
