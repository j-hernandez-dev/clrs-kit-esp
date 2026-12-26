import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { presentCostLines } from "../../src/api/host/analysis.js";

/** Cada cambio exige analizar el programa: se espera a que se deje de escribir. */
const UPDATE_DELAY = 180;

/** El costo algorítmico junto a cada línea, en todos los editores visibles de CLRS. */
export class CLRSCostDecorator {
    #subscriptions = [];

    #changed = new Set();

    #timer = null;

    constructor(options = {}) {
        this.analyzeCostUseCase = requirePort(options.analyzeCostUseCase, "analyzeCostUseCase", ["execute"]);
        this.documentAnalysisService = options.documentAnalysisService == null
            ? null
            : requirePort(options.documentAnalysisService, "documentAnalysisService", ["analyzeDocument"]);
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
            this.documentAnalysisService?.onDidInvalidate?.(uris => this.#schedule(uris))
        ].filter(subscription => subscription != null);
        this.refresh();
    }

    /** Vuelve a dibujar los editores visibles, o sólo los de esos documentos. */
    refresh(uris = null) {
        for (const editor of this.vscode.window.visibleTextEditors ?? []) {
            if (uris == null || uris.has(editor.document.uri.toString())) {
                this.update(editor);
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

    update(editor) {
        const { document } = editor;

        if (document.languageId !== this.languageId) {
            return;
        }

        const result = this.viewState.showCost ? this.getCostAnalysisResult(document) : null;

        if (!result?.ok) {
            editor.setDecorations(this.decoration, []);
            return;
        }

        // Alineado a la derecha de la línea más larga.
        let column = 0;

        for (let line = 0; line < document.lineCount; line += 1) {
            column = Math.max(column, document.lineAt(line).text.length);
        }

        // El texto y la explicación salen de la misma presentación que el
        // informe de complejidad (`presentCostLines`).
        editor.setDecorations(
            this.decoration,
            presentCostLines(result.value).map(line => this.createDecoration(line, column))
        );
    }

    getCostAnalysisResult(document) {
        if (this.documentAnalysisService == null) {
            return this.analyzeCostUseCase.execute({
                sourceCode: document.getText(),
                sourcePath: document.uri?.scheme === "file" ? document.uri.fsPath : null
            });
        }

        try {
            // Solo las líneas de este documento, no las de sus incluidos.
            const snapshot = this.documentAnalysisService.analyzeDocument(document);

            return typeof snapshot.getDocumentCostAnalysisResult === "function"
                ? snapshot.getDocumentCostAnalysisResult()
                : snapshot.getCostAnalysisResult();
        } catch (error) {
            return { ok: false, value: null, errors: [error] };
        }
    }

    createDecoration({ line, text, hover }, column) {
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
