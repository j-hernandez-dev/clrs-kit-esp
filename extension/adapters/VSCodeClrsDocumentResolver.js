import { createDisposableGroup } from "../application/DisposableStore.js";

/**
 * Conserva el último editor CLRS mientras una vista nativa de VS Code, como
 * un Walkthrough, ocupa el área del editor y activeTextEditor queda vacío.
 */
export class VSCodeClrsDocumentResolver {

    constructor(vscodeApi, languageId) {
        this.vscode = vscodeApi;
        this.languageId = languageId;
        this.lastEditor = null;
        this.#remember(
            this.vscode.window.activeTextEditor
        );

        this.resources = createDisposableGroup(scope => {
            scope.add(this.vscode.window.onDidChangeActiveTextEditor?.(
                editor => this.#remember(editor, { clearForOtherLanguage: true })
            ));
            scope.add(this.vscode.workspace.onDidCloseTextDocument?.(document => {
                if (this.lastEditor?.document === document) {
                    this.lastEditor = null;
                }
            }));
        });
    }

    getEditor() {
        const activeEditor = this.vscode.window
            .activeTextEditor;

        if (activeEditor != null) {
            if (!this.#isClrsEditor(activeEditor)) {
                return null;
            }

            this.lastEditor = activeEditor;
            return activeEditor;
        }

        if (!this.#isClrsEditor(this.lastEditor)) {
            this.lastEditor = null;
            return null;
        }

        return this.lastEditor;
    }

    getDocument() {
        return this.getEditor()?.document ?? null;
    }

    dispose() {
        this.lastEditor = null;
        this.resources.dispose();
    }

    #remember(editor, options = {}) {
        if (this.#isClrsEditor(editor)) {
            this.lastEditor = editor;
        } else if (
            editor != null &&
            options.clearForOtherLanguage === true
        ) {
            this.lastEditor = null;
        }
    }

    #isClrsEditor(editor) {
        return (
            editor?.document?.languageId ===
                this.languageId &&
            editor.document.isClosed !== true
        );
    }
}
