import { EditorDocument } from "./EditorDocument.js";
import { createJavaScriptProjectOutputLines } from "../presentation/JavaScriptProjectOutput.js";

/** El programa en uso y los avisos al exportarlo. */
export class VSCodeCodeHost {

    constructor(
        vscodeApi,
        options,
        dependencies = {}
    ) {
        this.vscode = vscodeApi;
        this.outputChannelName =
            options.outputChannelName;
        this.outputChannel = null;
        this.documentResolver = dependencies.documentResolver;
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    getActiveDocument(uri = null) {
        const editor = this.documentResolver.getTextEditor(uri);

        return editor == null ? null : new EditorDocument(this.vscode, editor.document);
    }

    async withExportProgress(operation) {
        return this.vscode.window.withProgress({ location: this.vscode.ProgressLocation.Notification,
            title: "Generando el proyecto JavaScript", cancellable: true }, async (_progress, token) => {
            const controller = new AbortController();
            const subscription = token.onCancellationRequested(() => controller.abort());
            if (token.isCancellationRequested) { controller.abort(); }
            try { return await operation(controller.signal); }
            finally { subscription.dispose(); }
        });
    }

    showGeneratedPath(outputPath, project) {
        const channel =
            this.getOutputChannel();

        channel.clear();
        channel.show(true);
        for (const line of createJavaScriptProjectOutputLines(outputPath, project)) {
            channel.appendLine(line);
        }
    }

    getOutputChannel() {
        if (!this.outputChannel) {
            this.outputChannel =
                this.vscode.window
                    .createOutputChannel(
                        this.outputChannelName
                    );
        }

        return this.outputChannel;
    }

    dispose() {
        this.outputChannel?.dispose?.();
        this.outputChannel = null;
    }
}
