import path from "node:path";

import { EditorDocument } from "./EditorDocument.js";

/** Lo que el depurador necesita del editor: el programa y dónde iniciar la sesión. */
export class VSCodeDebugHost {

    constructor(vscodeApi, documentResolver) {
        this.vscode = vscodeApi;
        this.documentResolver = documentResolver;
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    getActiveDocument(uri = null) {
        const document = this.documentResolver.getDocument(uri);

        return document == null ? null : new EditorDocument(this.vscode, document);
    }

    getWorkspaceFolder(document) {
        return this.vscode.workspace.getWorkspaceFolder(document.uri);
    }

    /** La carpeta de la que parten los archivos que usa un programa: la abierta o, si no hay ninguna, la suya. */
    getProgramFolder(filePath) {
        const { Uri, workspace } = this.vscode;

        return workspace.getWorkspaceFolder(Uri.file(filePath))?.uri.fsPath ?? path.dirname(filePath);
    }

    startDebugging(folder, configuration) {
        return this.vscode.debug.startDebugging(folder, configuration);
    }
}
