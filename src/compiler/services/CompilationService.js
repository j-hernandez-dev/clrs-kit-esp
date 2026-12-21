import {
    CostAnalysisVisitor
} from "../../complex/CostAnalysisVisitor.js";
import { ProgramCompilationService } from "./ProgramCompilationService.js";

export { ProgramCompilationService } from "./ProgramCompilationService.js";

/**
 * Coordina frontend, generación, persistencia, ejecución y costo.
 */
export class CompilationService extends ProgramCompilationService {

    constructor(options = {}) {
        super(options);
        this.costAnalyzerFactory =
            options.costAnalyzerFactory ??
            (() => new CostAnalysisVisitor());
    }

    analyzeAST(ast) {
        this.analyzeSemantics(ast);

        return this.analyzeCostAST(ast);
    }

    /**
     * Calcula el costo de un AST que ya superó el frontend y la semántica.
     * Permite que consumidores interactivos reutilicen un snapshot previo.
     */
    analyzeCostAST(ast) {
        return this.costAnalyzerFactory()
            .costAnalysis(ast);
    }

    /** `sourcePath` hace falta si el archivo incluye otros. */
    analyzeSource(sourceCode, sourcePath = null) {
        const { ast, semanticModel } =
            this.prepareSource(sourceCode, sourcePath);

        if (semanticModel != null) {
            return this.analyzeCostAST(ast);
        }

        return this.analyzeAST(ast);
    }
}
