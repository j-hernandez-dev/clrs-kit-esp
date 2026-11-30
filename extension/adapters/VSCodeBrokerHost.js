import path from "node:path";
import { WebviewMode } from "../../src/api/shared/webview.js";
import { createVSCodeWebviewPanel } from "./VSCodeWebviewPanel.js";

export class VSCodeBrokerHost {

    constructor(
        vscodeApi,
        loadWebviewHtml,
        options
    ) {
        this.vscode = vscodeApi;
        this.loadWebviewHtml =
            loadWebviewHtml;
        this.viewType =
            options.brokerViewType;
        this.title =
            options.brokerTitle;
        this.languageId =
            options.languageId;
    }

    createPanel(context) {
        const documentName =
            this.#getActiveDocumentName();
        const panelTitle = documentName
            ? `${this.title} - ${documentName}`
            : this.title;
        return createVSCodeWebviewPanel(this.vscode, this.loadWebviewHtml, {
            context, viewType: this.viewType, title: panelTitle, mode: WebviewMode.BROKER
        });
    }

    #getActiveDocumentName() {
        const document =
            this.vscode.window
                .activeTextEditor
                ?.document;

        if (
            !document ||
            document.languageId !==
                this.languageId
        ) {
            return null;
        }

        const filePath =
            document.uri?.fsPath ??
            document.fileName ??
            document.uri?.path ??
            "";

        return path.basename(filePath) ||
            null;
    }

}
