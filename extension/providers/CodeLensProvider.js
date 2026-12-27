import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { withoutInternalMark } from "../../src/api/host/analysis.js";
import { readDocumentCost } from "./DocumentCost.js";

/** Con el costo a la vista, un enlace sobre cada función abre su análisis en el informe. */
export class CLRSCodeLensProvider {

    constructor(options = {}) {
        this.vscode = requireObject(options.vscodeApi, "vscodeApi");
        this.documentAnalysisService = requirePort(options.documentAnalysisService, "documentAnalysisService", ["analyzeDocument"]);
        this.viewState = requireObject(options.viewState, "viewState");
        this.languageId = options.languageId;
        this.eventEmitter = new this.vscode.EventEmitter();
        this.onDidChangeCodeLenses = this.eventEmitter.event;
    }

    refresh() {
        this.eventEmitter.fire();
    }

    dispose() {
        this.eventEmitter.dispose();
    }

    provideCodeLenses(document) {
        if (document.languageId !== this.languageId || !this.viewState.showCost) { return []; }

        return findFunctions(readDocumentCost(this.documentAnalysisService, document)?.statementsCost ?? [])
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
