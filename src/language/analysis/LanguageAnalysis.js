import { parseSource } from "../LanguageFrontend.js";
import { SemanticAnalyzer } from "../../semantic/SemanticAnalyzer.js";

/** Frontera neutral de análisis. Acepta fuente o AST, sin dependencias del runtime. */
export class LanguageAnalysis {

    constructor(options = {}) {
        this.parseSource = options.parseSource ?? parseSource;
        this.semanticAnalyzer = options.semanticAnalyzer ?? new SemanticAnalyzer();
    }

    /** `options.sourceId` marca las ubicaciones con su archivo de origen. */
    parse(sourceCode, options = {}) {
        return this.parseSource(sourceCode, options);
    }

    analyzeAST(ast) {
        return this.semanticAnalyzer.analyze(ast);
    }

    /** Como `analyzeAST`, pero devuelve los errores del programa junto con su modelo. */
    collectAST(ast) {
        return this.semanticAnalyzer.collect(ast);
    }
}
