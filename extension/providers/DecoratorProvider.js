import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";
import {
    presentCostLines
} from "../../src/api/host/analysis.js";

export class CLRSCostDecorator {

    constructor(options = {}) {
        this.analyzeCostUseCase =
            requirePort(
                options.analyzeCostUseCase,
                "analyzeCostUseCase",
                ["execute"]
            );
        this.documentAnalysisService =
            options.documentAnalysisService == null
                ? null
                : requirePort(
                    options
                        .documentAnalysisService,
                    "documentAnalysisService",
                    ["analyzeDocument"]
                );
        this.vscode =
            requireObject(
                options.vscodeApi,
                "vscodeApi"
            );
        this.viewState =
            requireObject(
                options.viewState,
                "viewState"
            );
        this.languageId =
            options.languageId;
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

    update(editor) {

        if (!editor) return;

        if (!this.viewState.showCost) {
            editor.setDecorations(
                this.decoration,
                []
            );
            return;
        }

        if (
            editor.document.languageId !==
            this.languageId
        ) return;

        const result =
            this.getCostAnalysisResult(
                editor.document
            );
        const tree =
            result.ok
                ? result.value
                : null;
        if (!tree) {
            editor.setDecorations(
                this.decoration,
                []
            );
            return;
        }

        //==========================================
        // Longitud de la línea más larga
        //==========================================

        let maxLength = 0;

        for (let i = 0; i < editor.document.lineCount; i++) {

            maxLength = Math.max(
                maxLength,
                editor.document.lineAt(i).text.length
            );
        }

        // El texto y la explicación salen de la misma presentación que el
        // informe de complejidad (`presentCostLines`).
        const decorations =
            presentCostLines(tree).map(line =>
                this.createDecoration(
                    line,
                    maxLength
                )
            );

        editor.setDecorations(
            this.decoration,
            decorations
        );
    }

    getCostAnalysisResult(document) {
        if (
            this.documentAnalysisService != null
        ) {
            try {
                // Solo las líneas de este documento, no las de sus incluidos.
                const snapshot = this
                    .documentAnalysisService
                    .analyzeDocument(document);

                return typeof snapshot.getDocumentCostAnalysisResult === "function"
                    ? snapshot.getDocumentCostAnalysisResult()
                    : snapshot.getCostAnalysisResult();
            } catch (error) {
                return failedAnalysis(error);
            }
        }

        return this.analyzeCostUseCase
            .execute({
                sourceCode:
                    document.getText(),
                sourcePath:
                    document.uri?.scheme === "file"
                        ? document.uri.fsPath
                        : null
            });
    }

    createDecoration(
        { line, text, hover },
        maxLength
    ) {
        const decoration = {
            range: new this.vscode.Range(
                line,
                maxLength,
                line,
                maxLength
            ),
            renderOptions: {
                after: {
                    contentText:
                        ` ⟶ ${text}`
                }
            }
        };

        if (hover) {
            decoration.hoverMessage =
                typeof this.vscode.MarkdownString === "function"
                    ? new this.vscode.MarkdownString(hover)
                    : hover;
        }

        return decoration;
    }

    dispose() {
        this.decoration.dispose();
    }
}

function failedAnalysis(error) {
    return {
        ok: false,
        value: null,
        errors: [error]
    };
}
