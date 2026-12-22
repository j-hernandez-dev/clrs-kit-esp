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
        return this.analyzeCostAST(
            ast,
            this.analyzeSemantics(ast)
        );
    }

    /**
     * Calcula el costo de un AST que ya superó el frontend y la semántica.
     * Permite que consumidores interactivos reutilicen un snapshot previo.
     * `semanticModel` es el de ese AST.
     */
    analyzeCostAST(ast, semanticModel = null) {
        return this.costAnalyzerFactory()
            .costAnalysis(ast, { semanticModel });
    }

    /** `sourcePath` hace falta si el archivo incluye otros. */
    analyzeSource(sourceCode, sourcePath = null) {
        const { ast, semanticModel } =
            this.prepareSource(sourceCode, sourcePath);

        if (semanticModel != null) {
            return this.analyzeCostAST(ast, semanticModel);
        }

        return this.analyzeAST(ast);
    }
}
