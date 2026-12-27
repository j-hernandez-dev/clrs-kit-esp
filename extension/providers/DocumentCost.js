/**
 * El costo de las líneas de un documento, sin las de los archivos que incluye.
 *
 * @returns {any|null} null si el programa todavía no se puede analizar
 */
export function readDocumentCost(documentAnalysisService, document) {
    try {
        const result = documentAnalysisService.analyzeDocument(document).getDocumentCostAnalysisResult();

        return result.ok ? result.value : null;
    } catch {
        return null;
    }
}
