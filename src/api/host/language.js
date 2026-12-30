// Servicios documentales del host y navegación semántica.
export { highlightFunctionSource } from "../../language/SourceHighlighting.js";
export { DocumentAnalysisService } from "../../language/analysis/DocumentAnalysisService.js";
export { ProgramAnalysis } from "../../language/analysis/ProgramAnalysis.js";
export { isDocumentAnalysisCancelled } from "../../language/analysis/DocumentAnalysisCancellation.js";

export {
    CLRSCorrectionExplanationPlanner,
    CLRSCorrectionPlanner
} from "../../language/corrections/index.js";
export { LanguageDiagnosticsService } from "../../language/diagnostics/LanguageDiagnosticsService.js";
export { MemoryDiagnosticsService } from "../../language/diagnostics/MemoryDiagnosticsService.js";
export { SemanticCallDiagnosticsService } from "../../language/diagnostics/SemanticCallDiagnosticsService.js";
export { CLRSFormatter } from "../../language/formatting/CLRSFormatter.js";
export {
    LanguageCompletionKind,
    LanguageIntelligenceService
} from "../../language/intelligence/LanguageIntelligenceService.js";
export {
    CLRS_SEMANTIC_TOKEN_MODIFIERS,
    CLRS_SEMANTIC_TOKEN_TYPES,
    SemanticTokenService
} from "../../language/intelligence/SemanticTokenService.js";
export { RenameService } from "../../language/refactoring/RenameService.js";
export { normalizeSourcePath, relativeSourcePath, sourceDirectory, sourcePathKey } from "../../language/linking/SourcePaths.js";
export { linkProgram } from "../../language/linking/ProgramLinker.js";
export {
    canonicalSource,
    createIncludeSpecifier,
    includesSource,
    resolveIncludedSource,
    scanIncludeHeader
} from "../../language/linking/IncludeHeader.js";
export {
    getSemanticCallGraph,
    SemanticCallVertexKind
} from "../../semantic/SemanticCallGraph.js";
export { getSemanticNavigationIndex, STRUCTURE_FIELD_KIND } from "../../semantic/SemanticNavigationIndex.js";
export { SemanticSymbolKind } from "../../semantic/SemanticSymbol.js";
