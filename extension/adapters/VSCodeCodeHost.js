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
}
