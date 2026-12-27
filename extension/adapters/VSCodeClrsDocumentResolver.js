import { sourcePathKey } from "../../src/api/host/language.js";
import { createDisposableGroup } from "../application/DisposableStore.js";

/**
 * El programa al que se refiere una acción: el del botón que se pulsó o el del
 * editor activo. Si el foco está donde no hay ninguno, como el inicio guiado, el
 * panel Salida o una ventana de CLRS, es el último que se usó.
 */
export class VSCodeClrsDocumentResolver {
    #lastEditor = null;

    constructor(vscodeApi, languageId) {
        this.vscode = vscodeApi;
        this.languageId = languageId;
        this.#remember(vscodeApi.window.activeTextEditor);

        this.resources = createDisposableGroup(scope => {
            scope.add(vscodeApi.window.onDidChangeActiveTextEditor(editor => this.#remember(editor)));
            scope.add(vscodeApi.workspace.onDidCloseTextDocument(document => {
                if (this.#lastEditor?.document === document) { this.#lastEditor = null; }
            }));
        });
    }

    /** @param {any} [uri] el documento del botón. Sin uno, se busca el programa en uso */
    getEditor(uri = null) {
        if (uri != null) {
            return this.vscode.window.visibleTextEditors.find(editor =>
                this.#isClrsEditor(editor) && uriKey(editor.document.uri) === uriKey(uri)) ?? null;
        }

        this.#remember(this.vscode.window.activeTextEditor);

        return this.#isClrsEditor(this.#lastEditor) ? this.#lastEditor : null;
    }

    getDocument(uri = null) {
        return this.getEditor(uri)?.document ?? null;
    }

    /** Como `getEditor`, pero también vale un archivo activo con otra extensión: se puede ejecutar. */
    getTextEditor(uri = null) {
        const { activeTextEditor } = this.vscode.window;

        return this.getEditor(uri) ?? (uri == null && isInEditorArea(activeTextEditor) ? activeTextEditor : null);
    }

    dispose() {
        this.#lastEditor = null;
        this.resources.dispose();
    }

    /** Pasar a otro archivo hace olvidar el programa; pasar a un panel, no. */
    #remember(editor) {
        if (this.#isClrsEditor(editor)) { this.#lastEditor = editor; }
        else if (isInEditorArea(editor)) { this.#lastEditor = null; }
    }

    #isClrsEditor(editor) {
        return editor?.document?.languageId === this.languageId && editor.document.isClosed !== true;
    }
}

/** El panel Salida también es un editor de texto, pero VS Code no le da una columna. */
function isInEditorArea(editor) {
    return editor?.viewColumn != null;
}

function uriKey(uri) {
    return uri.scheme === "file" ? sourcePathKey(uri.fsPath) : uri.toString();
}
