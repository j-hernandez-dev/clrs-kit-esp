import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { withoutInternalMark } from "../../src/api/host/analysis.js";
import { readDocumentCost } from "./DocumentCost.js";

/** Con el costo a la vista, un enlace sobre cada función abre su análisis en el informe. */
export class CLRSCodeLensProvider {

    constructor(options = {}) {
        this.vscode = requireObject(options.vscodeApi, "vscodeApi");
        this.documentAnalysisService = requirePort(options.documentAnalysisService, "documentAnalysisService", ["analyzeDocumentAsync", "onDidInvalidate"]);
        this.viewState = requireObject(options.viewState, "viewState");
        this.languageId = options.languageId;
        this.eventEmitter = new this.vscode.EventEmitter();
        this.onDidChangeCodeLenses = this.eventEmitter.event;
        // VS Code sólo los vuelve a pedir cuando cambia el texto del documento.
        this.invalidations = this.documentAnalysisService.onDidInvalidate(() => {
            if (this.viewState.showCost) { this.refresh(); }
        });
    }

    refresh() {
        this.eventEmitter.fire();
    }

    dispose() {
        this.invalidations.dispose();
        this.eventEmitter.dispose();
    }

    async provideCodeLenses(document) {
        if (document.languageId !== this.languageId || !this.viewState.showCost) { return []; }

        const cost = await readDocumentCost(this.documentAnalysisService, document);

        return findFunctions(cost?.statementsCost ?? [])
            .map(node => this.createLens(node));
    }

    createLens({ location, functionCostSummary }) {
        const line = Math.max(0, location.startLine - 1);

        return new this.vscode.CodeLens(new this.vscode.Range(line, 0, line, 0), {
            title: "Ver análisis de complejidad",
            command: "CLRS.showComplexityReport",
            arguments: [{ functionId: withoutInternalMark(functionCostSummary?.name ?? null) }]
        });
    }
}

/** También las que se declaran dentro de otra función o de un bloque. */
function findFunctions(nodes) {
    return nodes.flatMap(node => [
        ...(node.type === "FunctionDeclaration" ? [node] : []),
        ...findFunctions(node.instructions ?? [])
    ]);
}
