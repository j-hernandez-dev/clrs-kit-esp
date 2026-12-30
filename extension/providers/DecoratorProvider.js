import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { presentCostLines } from "../../src/api/host/analysis.js";
import { readDocumentCost } from "./DocumentCost.js";

/** Cada cambio exige analizar el programa: se espera a que se deje de escribir. */
const UPDATE_DELAY = 180;

/** El costo algorítmico junto a cada línea, en todos los editores visibles de CLRS. */
export class CLRSCostDecorator {
    #subscriptions = [];

    #changed = new Set();

    #timer = null;

    constructor(options = {}) {
        this.documentAnalysisService = requirePort(
            options.documentAnalysisService, "documentAnalysisService", ["analyzeDocumentAsync", "onDidInvalidate"]);
        this.vscode = requireObject(options.vscodeApi, "vscodeApi");
        this.viewState = requireObject(options.viewState, "viewState");
        this.languageId = options.languageId;
        this.updateDelay = options.updateDelay ?? UPDATE_DELAY;
        this.decoration = this.vscode.window.createTextEditorDecorationType({
            after: {
                margin: "0 0 0 2em",
                color: new this.vscode.ThemeColor("editorCodeLens.foreground"),
                fontStyle: "normal",
                fontWeight: "normal"
            },
            rangeBehavior: this.vscode.DecorationRangeBehavior.OpenClosed
        });
    }

    /** Mantiene el costo al día al abrir editores, al escribir y al cambiar un archivo incluido. */
    start() {
        const { window, workspace } = this.vscode;

        this.#subscriptions = [
            window.onDidChangeVisibleTextEditors(() => this.refresh()),
            workspace.onDidChangeTextDocument(({ document }) => this.#schedule([document.uri.toString()])),
            this.documentAnalysisService.onDidInvalidate(uris => this.#schedule(uris))
        ];
        this.refresh();
    }

    /** Vuelve a dibujar los editores visibles, o sólo los de esos documentos. */
    refresh(uris = null) {
        for (const editor of this.vscode.window.visibleTextEditors ?? []) {
            if (uris == null || uris.has(editor.document.uri.toString())) {
                void this.update(editor);
            }
        }
    }

    #schedule(uris) {
        if (!this.viewState.showCost) {
            return;
        }

        uris.forEach(uri => this.#changed.add(uri));
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => {
            const changed = this.#changed;

            this.#changed = new Set();
            this.refresh(changed);
        }, this.updateDelay);
    }

    async update(editor) {
        const { document } = editor;
        const { version } = document;

        if (document.languageId !== this.languageId) {
            return;
        }

        const cost = this.viewState.showCost ? await readDocumentCost(this.documentAnalysisService, document) : null;

        // Mientras se calculaba pudo cambiar el texto, y entonces ya se pidió otra vez, o dejar de mostrarse el costo.
        if (cost === undefined || document.version !== version || (cost != null && !this.viewState.showCost)) {
            return;
        }

        if (cost == null) {
            editor.setDecorations(this.decoration, []);
            return;
        }

        // El texto y la explicación salen de la misma presentación que el
        // informe de complejidad (`presentCostLines`).
        editor.setDecorations(this.decoration, presentCostLines(cost).map(line => this.createDecoration(document, line)));
    }

    /** Al final de su línea. */
    createDecoration(document, { line, text, hover }) {
        const column = document.lineAt(line).text.length;

        return {
            range: new this.vscode.Range(line, column, line, column),
            renderOptions: { after: { contentText: ` ⟶ ${text}` } },
            ...(hover ? { hoverMessage: new this.vscode.MarkdownString(hover) } : {})
        };
    }

    dispose() {
        clearTimeout(this.#timer);
        this.#subscriptions.forEach(subscription => subscription.dispose());
        this.#subscriptions = [];
        this.decoration.dispose();
    }
}
