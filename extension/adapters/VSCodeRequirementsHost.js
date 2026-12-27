import path from "node:path";

import { WebviewMode } from "../../src/api/shared/webview.js";
import { createVSCodeRange } from "./VSCodeLocations.js";
import { MARKDOWN_FILE, PDF_FILE, saveExportFile } from "./ExportFile.js";
import { describeRequirementDocument } from "./RequirementDocuments.js";
import { createVSCodeWebviewPanel } from "./VSCodeWebviewPanel.js";

/**
 * Ventana de la especificación de requisitos y su relación con el editor.
 *
 * Una sesión es el documento del que parte el proyecto. Guarda su URI y no el
 * documento, que puede cerrarse y volver a abrirse con la ventana abierta.
 *
 * @typedef {{ uri: any, viewColumn: number, text: string|null }} RequirementSession
 *   `text` es lo último que se leyó de él.
 * @typedef {{
 *   session: RequirementSession, title: string, root: string|null, isFiltered: boolean, isCurrent: () => boolean
 * }} ExportTarget
 */
export class VSCodeRequirementsHost {

    constructor({ vscodeApi, loadWebviewHtml, documentResolver, capabilities, viewType, titlePrefix }) {
        this.vscode = vscodeApi;
        this.loadWebviewHtml = loadWebviewHtml;
        this.documentResolver = documentResolver;
        this.capabilities = capabilities;
        this.viewType = viewType;
        this.titlePrefix = titlePrefix;
    }

    /**
     * @param {any} [uri] el documento del botón que se pulsó
     * @returns {RequirementSession|null}
     */
    getActiveSession(uri = null) {
        const editor = this.documentResolver.getEditor(uri);

        return editor == null ? null : { uri: editor.document.uri, viewColumn: editor.viewColumn, text: null };
    }

    /**
     * El documento de la sesión, abierto o en el disco. null si nunca se
     * guardó y ya se cerró.
     */
    describe(session) {
        const document = this.#findDocument(session.uri);

        if (document != null) {
            const description = describeRequirementDocument(document);
            session.text = description.sourceCode;

            return description;
        }

        return session.uri.scheme !== "file" ? null : {
            sourceCode: null, documentName: path.basename(session.uri.fsPath), sourcePath: session.uri.fsPath
        };
    }

    /**
     * Al guardar por primera vez un documento, VS Code lo cierra y abre otro
     * con el mismo texto.
     */
    findSavedCopy(session) {
        const active = this.getActiveSession();

        return active != null && this.#findDocument(active.uri)?.getText() === session.text ? active : null;
    }

    /** Avisa cuando se mueve en VS Code el archivo de la sesión o una carpeta que lo contiene. */
    onDidMove(getSession, listener) {
        return this.vscode.workspace.onDidRenameFiles(({ files }) => {
            const session = getSession();
            const moved = session?.uri.scheme === "file" &&
                files.find(({ oldUri }) => isInside(oldUri.fsPath, session.uri.fsPath));

            if (moved) {
                const { oldUri, newUri } = moved;
                const relative = path.relative(oldUri.fsPath, session.uri.fsPath);

                listener({ ...session, uri: this.vscode.Uri.file(path.join(newUri.fsPath, relative)) });
            }
        });
    }

    createPanel(context, title) {
        return createVSCodeWebviewPanel(this.vscode, this.loadWebviewHtml, {
            context, viewType: this.viewType, title, mode: WebviewMode.REQUIREMENTS
        });
    }

    /** El archivo desde el que se busca el proyecto, como en las demás vistas. */
    titleOf(documentName) {
        return `${this.titlePrefix} - ${documentName}`;
    }

    schedule(callback, milliseconds) {
        const timer = setTimeout(callback, milliseconds);

        return { dispose: () => clearTimeout(timer) };
    }

    /** Abre el archivo de la ubicación junto a la ventana, no encima de ella. */
    async revealLocation({ uri: ownUri, viewColumn }, location) {
        const { window, workspace, Uri, Selection, TextEditorRevealType } = this.vscode;
        const uri = location.sourceId == null ? ownUri : Uri.file(location.sourceId);
        const document = await workspace.openTextDocument(uri);
        const visible = window.visibleTextEditors?.find(editor => editor.document === document);
        const editor = await window.showTextDocument(document, {
            viewColumn: visible?.viewColumn ?? viewColumn, preserveFocus: false, preview: false
        });
        const range = createVSCodeRange(this.vscode, document, location);

        editor.selection = new Selection(range.start, range.start);
        editor.revealRange(range, TextEditorRevealType.InCenterIfOutsideViewport);

        return true;
    }

    /** @param {Uint8Array} pdf @param {ExportTarget} target */
    savePdf(pdf, target) {
        return this.#save(pdf, PDF_FILE, target);
    }

    /** @param {string} markdown @param {ExportTarget} target */
    saveMarkdown(markdown, target) {
        return this.#save(Buffer.from(markdown, "utf8"), MARKDOWN_FILE, target);
    }

    /** Propone la carpeta del proyecto y un nombre con su título, y con `-filtrados` si no están todos. */
    #save(contents, type, { session, title, root, isFiltered, isCurrent }) {
        return saveExportFile({ vscodeApi: this.vscode, capabilities: this.capabilities }, contents, {
            documentUri: session.uri,
            directory: root == null ? null : this.vscode.Uri.file(root),
            fileName: `${fileNameOf(title)}-requisitos${isFiltered ? "-filtrados" : ""}.${type.extension}`,
            saveLabel: "Guardar especificación",
            type,
            isCurrent
        });
    }

    #findDocument(uri) {
        return (this.vscode.workspace.textDocuments ?? [])
            .find(document => document.isClosed !== true && document.uri.toString() === uri.toString()) ?? null;
    }
}

/** El título de un proyecto es libre: se quita lo que un nombre de archivo no admite. */
function fileNameOf(title) {
    const name = title.replace(/\.clrs$/u, "").replace(/[\p{Cc}\\/:*?"<>|]+/gu, " ").replace(/\s+/gu, " ").trim();

    return name.slice(0, 80).replace(/[. ]+$/u, "") || "proyecto";
}

function isInside(directory, file) {
    const relative = path.relative(directory, file);

    return !relative.startsWith("..") && !path.isAbsolute(relative);
}
