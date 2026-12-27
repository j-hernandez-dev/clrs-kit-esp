import path from "node:path";
import { WebviewMode } from "../../src/api/shared/webview.js";
import { sourcePathKey } from "../../src/api/host/language.js";
import { LIBRARY_MODULE_HELP } from "../../src/api/shared/standard-library.js";
import { DiagramDocumentSession } from "./DiagramDocumentSession.js";
import { watchSourceFile } from "./SourceFileWatcher.js";
import { createVSCodeWebviewPanel } from "./VSCodeWebviewPanel.js";
import { createWorkspaceCapabilities, WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

/** Lo que el diagramador necesita de VS Code: documentos, diálogos y el panel. */
export class VSCodeDiagramHost {

    constructor(vscodeApi, loadWebviewHtml, options) {
        this.vscode = vscodeApi;
        this.capabilities = options.capabilities ?? createWorkspaceCapabilities(vscodeApi.workspace);
        this.loadWebviewHtml = loadWebviewHtml;
        this.viewType = options.diagramViewType;
        this.titlePrefix = options.diagramTitlePrefix;
        this.documentResolver = options.documentResolver;
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    getActiveDocument(uri = null) {
        const editor = this.documentResolver.getTextEditor(uri);

        return editor ? new DiagramDocumentSession(this.vscode, editor) : null;
    }

    createPanel(context, document) {
        return createVSCodeWebviewPanel(this.vscode, this.loadWebviewHtml, {
            context, viewType: this.viewType, title: this.panelTitle(document), mode: WebviewMode.DIAGRAM
        });
    }

    panelTitle(document) {
        return `${this.titlePrefix} - ${document.fileName}`;
    }

    /**
     * Pregunta qué incluir: una de estas bibliotecas o un archivo. Devuelve
     * `{ library }`, con null si se eligió un archivo, o null si se canceló.
     */
    async pickIncludeKind(document, libraries) {
        const { window, QuickPickItemKind } = this.vscode;
        const choice = await window.showQuickPick([
            { label: "Bibliotecas", kind: QuickPickItemKind.Separator },
            ...libraries.map(library => ({ label: library, detail: LIBRARY_MODULE_HELP[library], library })),
            { label: "Archivos", kind: QuickPickItemKind.Separator },
            { label: "Elegir un archivo…", library: null }
        ], {
            title: `Incluir en ${document.fileName}`,
            placeHolder: "Elige una biblioteca o un archivo CLRS"
        });

        return choice == null ? null : { library: choice.library };
    }

    /**
     * Pide el archivo que se incluirá, empezando en la carpeta del proyecto.
     * Devuelve su ruta en disco, o null si se canceló.
     */
    async pickIncludeFile(document) {
        const { uri } = document.document;
        const folder = this.vscode.workspace.getWorkspaceFolder?.(uri)?.uri ??
            this.vscode.Uri.file(path.dirname(document.filePath));
        const selection = await this.vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            defaultUri: folder,
            filters: { "Archivos CLRS": ["clrs"] },
            openLabel: "Incluir",
            title: `Selecciona el archivo CLRS que se incluirá en ${document.fileName}`
        });

        return selection?.[0]?.fsPath ?? null;
    }

    /** Abre un archivo incluido junto a su documento, sin tapar el diagrama. */
    async openIncludedDocument(document, sourceId) {
        const target = await this.vscode.workspace.openTextDocument(this.vscode.Uri.file(sourceId));
        const editor = await this.vscode.window.showTextDocument(target, {
            viewColumn: document.resolveEditor?.()?.viewColumn ?? this.vscode.ViewColumn.One,
            preserveFocus: false,
            preview: false
        });

        return new DiagramDocumentSession(this.vscode, editor, { wholeDocument: true });
    }

    /** Avisa si cambia alguno de estos archivos, en el editor o en el disco. */
    onSourcesChange(sourceIds, listener) {
        const { workspace } = this.vscode;
        const watched = new Set(sourceIds.map(sourcePathKey));
        const fromDocument = document => {
            if (document?.uri?.scheme === "file" && watched.has(sourcePathKey(document.uri.fsPath))) {
                listener();
            }
        };

        return joinDisposables([
            workspace.onDidChangeTextDocument(event => fromDocument(event.document)),
            // Al cerrarse sin guardar, el contenido vuelve a ser el del disco.
            workspace.onDidCloseTextDocument(fromDocument),
            ...sourceIds.map(sourceId => watchSourceFile(this.vscode, sourceId, listener))
        ]);
    }

    /** Avisa si cambia el documento o si VS Code vuelve a abrir su archivo. */
    onDocumentChange(document, listener) {
        const { workspace } = this.vscode;
        const update = (changed, contentChanges) => {
            const change = document.updateDocument(changed, contentChanges);

            if (change != null) { listener(change); }
        };

        return joinDisposables([
            workspace.onDidChangeTextDocument(event => update(event.document, event.contentChanges)),
            workspace.onDidOpenTextDocument(opened => update(opened))
        ]);
    }

    onSelectionChange(document, listener) {
        return this.vscode.window.onDidChangeTextEditorSelection(event => {
            if (document.updateEditor(event.textEditor)) { listener(); }
        });
    }

    schedule(callback, milliseconds) {
        const timer = setTimeout(callback, milliseconds);

        return { dispose: () => clearTimeout(timer) };
    }

    async saveSvg(svg, { isCurrent = () => true } = {}) {
        this.capabilities.require(WorkspaceCapability.WRITE_FILES);

        if (!isCurrent()) { return false; }

        const uri = await this.vscode.window.showSaveDialog({
            saveLabel: "Guardar diagrama", filters: { SVG: ["svg"] }
        });

        if (!uri || !isCurrent()) { return false; }

        this.capabilities.require(WorkspaceCapability.WRITE_FILES);
        await this.vscode.workspace.fs.writeFile(uri, Buffer.from(svg, "utf8"));

        return true;
    }

    async saveDocument(document) {
        return document.save();
    }

    async reopenDocument(document) {
        return document.reopen();
    }

    async revealLocation(document, location) {
        return document.revealLocation(location);
    }

    async applySourceEdits(document, plan) {
        return document.applyEdits(plan);
    }
}

function joinDisposables(resources) {
    return {
        dispose() {
            for (const resource of resources) { resource.dispose(); }
        }
    };
}
