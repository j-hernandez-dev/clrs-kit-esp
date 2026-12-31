// Análisis de los documentos, colores de un fragmento e inclusión de archivos.
export { highlightFunctionSource } from "../../language/SourceHighlighting.js";
export { DocumentAnalysisService } from "../../language/analysis/DocumentAnalysisService.js";
export { ProgramAnalysis } from "../../language/analysis/ProgramAnalysis.js";
export { isDocumentAnalysisCancelled } from "../../language/analysis/DocumentAnalysisCancellation.js";
export { normalizeSourcePath, relativeSourcePath, sourceDirectory, sourcePathKey } from "../../language/linking/SourcePaths.js";
export {
    canonicalSource,
    createIncludeSpecifier,
    includesSource,
    resolveIncludedSource,
    scanIncludeHeader
} from "../../language/linking/IncludeHeader.js";
