import { isDocumentAnalysisCancelled } from "../../src/api/host/language.js";

/**
 * El costo de las líneas de un documento, sin las de los archivos que incluye.
 *
 * @returns {Promise<any|null|undefined>} null si el programa todavía no se puede analizar, y undefined si mientras tanto cambió:
 *   quien lo pidió lo volverá a pedir
 */
export async function readDocumentCost(documentAnalysisService, document) {
    try {
        const snapshot = await documentAnalysisService.analyzeDocumentAsync(document);
        const result = snapshot.getDocumentCostAnalysisResult();

        return result.ok ? result.value : null;
    } catch (error) {
        return isDocumentAnalysisCancelled(error) ? undefined : null;
    }
}
