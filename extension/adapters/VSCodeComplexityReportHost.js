import path from "node:path";
import { WebviewMode } from "../../src/api/shared/webview.js";
import { sourcePathKey } from "../../src/api/host/language.js";
import { PDF_FILE, saveExportFile } from "./ExportFile.js";
import { createVSCodeWebviewPanel } from "./VSCodeWebviewPanel.js";

export class VSCodeComplexityReportHost {

    constructor(
        vscodeApi,
        loadWebviewHtml,
        options
    ) {
        this.vscode = vscodeApi;
        this.loadWebviewHtml =
            loadWebviewHtml;
        this.viewType =
            options.complexityReportViewType;
        this.titlePrefix =
            options.complexityReportTitlePrefix;
        this.capabilities = options.capabilities;
        this.documentResolver = options.documentResolver;
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    getActiveDocument(uri = null) {
        const editor = this.documentResolver.getTextEditor(uri);

        return editor == null ? null : new ComplexityReportDocumentSession(this.vscode, editor);
    }

    createPanel(context, document) {
        return createVSCodeWebviewPanel(this.vscode, this.loadWebviewHtml, {
            context, viewType: this.viewType, title: `${this.titlePrefix} - ${document.fileName}`, mode: WebviewMode.REPORT
        });
    }

    onDocumentChange(document, listener) {
        return this.vscode.workspace
            .onDidChangeTextDocument(
                event => {
                    if (
                        event.document.uri
                            .toString() !==
                        document.documentUri
                    ) {
                        return;
                    }

                    document.updateDocument(
                        event.document
                    );
                    listener(event.document);
                }
            );
    }

    schedule(callback, milliseconds) {
        const timeoutId = setTimeout(
            callback,
            milliseconds
        );

        return {
            dispose() {
                clearTimeout(timeoutId);
            }
        };
    }

    revealLocation(document, location) {
        return document.revealLocation(
            location
        );
    }

    savePdf(pdf, { document, functionName, isCurrent }) {
        return saveExportFile({ vscodeApi: this.vscode, capabilities: this.capabilities }, pdf, {
            documentUri: document.document.uri,
            fileName: `${path.parse(document.fileName).name}-${functionName}-complejidad.pdf`,
            saveLabel: "Guardar informe",
            type: PDF_FILE,
            isCurrent
        });
    }
}

export class ComplexityReportDocumentSession {

    constructor(vscodeApi, editor) {
        this.vscode = vscodeApi;
        this.editor = editor;
        this.document = editor.document;
        this.documentUri =
            this.document.uri.toString();
        this.fileName = path.basename(
            this.document.uri.fsPath ??
            this.document.fileName
        );
    }

    get version() {
        return this.document.version ?? null;
    }

    getAnalysisDocument() {
        return this.document;
    }

    updateDocument(document) {
        if (
            document?.uri?.toString() !==
            this.documentUri
        ) {
            return false;
        }

        this.document = document;
        return true;
    }

    adopt(other) {
        if (
            other?.documentUri !==
                this.documentUri
        ) {
            return false;
        }

        this.editor = other.editor;
        this.document = other.document;
        return true;
    }

    metadata() {
        return {
            uri: this.documentUri,
            fileName: this.fileName,
            version: this.version
        };
    }

    /** La ubicación está en un archivo incluido, no en este documento. */
    isForeign(sourceId) {
        return typeof sourceId === "string" &&
            sourcePathKey(sourceId) !== sourcePathKey(this.document.uri.fsPath ?? this.document.fileName);
    }

    /**
     * Una función de un archivo incluido se muestra en ese archivo; el
     * informe sigue enlazado a su documento.
     */
    async revealInIncludedFile(sourceId, normalized) {
        const document = await this.vscode.workspace.openTextDocument(
            this.vscode.Uri.file(sourceId)
        );
        const range = document.validateRange(
            new this.vscode.Range(
                normalized.startLine - 1,
                normalized.startColumn - 1,
                normalized.endLine - 1,
                normalized.endColumn - 1
            )
        );
        const editor = await this.vscode.window.showTextDocument(document, {
            viewColumn: this.editor.viewColumn,
            preserveFocus: false,
            preview: false
        });

        editor.selection = new this.vscode.Selection(range.start, range.start);
        editor.revealRange(range, this.vscode.TextEditorRevealType.InCenterIfOutsideViewport);

        return true;
    }

    async revealLocation(location) {
        const normalized =
            normalizeLocation(location);

        if (!normalized) {
            return false;
        }

        if (this.isForeign(location?.sourceId)) {
            return this.revealInIncludedFile(location.sourceId, normalized);
        }

        const rawRange =
            new this.vscode.Range(
                normalized.startLine - 1,
                normalized.startColumn - 1,
                normalized.endLine - 1,
                normalized.endColumn - 1
            );
        const range =
            this.document
                .validateRange(rawRange);
        const editor =
            await this.vscode.window
                .showTextDocument(
                    this.document,
                    {
                        viewColumn:
                            this.editor
                                .viewColumn,
                        preserveFocus: false,
                        preview: false
                    }
                );

        this.editor = editor;
        editor.selection =
            new this.vscode.Selection(
                range.start,
                range.start
            );
        editor.revealRange(
            range,
            this.vscode
                .TextEditorRevealType
                .InCenterIfOutsideViewport
        );

        return true;
    }
}

function normalizeLocation(location) {
    const startLine =
        positiveInteger(location?.startLine);
    const startColumn =
        positiveInteger(
            location?.startColumn
        );

    if (
        startLine == null ||
        startColumn == null
    ) {
        return null;
    }

    return {
        startLine,
        startColumn,
        endLine:
            positiveInteger(
                location?.endLine
            ) ?? startLine,
        endColumn:
            positiveInteger(
                location?.endColumn
            ) ?? startColumn
    };
}

function positiveInteger(value) {
    return Number.isInteger(value) && value > 0
        ? value
        : null;
}
