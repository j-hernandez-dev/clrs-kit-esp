import { EditorDocument } from "./EditorDocument.js";

/** El programa en uso. */
export class VSCodeCodeHost {

    constructor(vscodeApi, documentResolver) {
        this.vscode = vscodeApi;
        this.documentResolver = documentResolver;
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    getActiveDocument(uri = null) {
        const editor = this.documentResolver.getTextEditor(uri);

        return editor == null ? null : new EditorDocument(this.vscode, editor.document);
    }

    /** Lo dice en la barra de estado mientras dura. */
    showProgress(title, run) {
        const { window, ProgressLocation } = this.vscode;

        return window.withProgress({ location: ProgressLocation.Window, title }, run);
    }

    /** En el explorador del sistema o, si el archivo está en otro equipo, en el de VS Code. */
    revealFile(filePath) {
        const { commands, env, Uri } = this.vscode;

        return commands.executeCommand(env.remoteName == null ? "revealFileInOS" : "revealInExplorer", Uri.file(filePath));
    }
}
