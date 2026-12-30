import { requireObject, requirePort } from "../../../src/api/shared/application.js";
import { formatDeveloperError } from "../../../src/api/shared/diagnostics.js";
import { isDocumentAnalysisCancelled } from "../../../src/api/host/language.js";

/**
 * Lo que comparten los proveedores de VS Code que responden con el análisis de un
 * documento: a cuáles atienden y qué hacen si algo falla.
 */
export class DocumentProvider {

    constructor({ vscodeApi, documentAnalysisService, languageId, developerLogger = console } = {}) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.documentAnalysisService = requirePort(
            documentAnalysisService, "documentAnalysisService", ["analyzeDocument"]);
        this.languageId = languageId;
        this.developerLogger = developerLogger;
        this.disposed = false;
    }

    isSupported(document) {
        return !this.disposed && document?.languageId === this.languageId;
    }

    /** Responde con el análisis del documento, o con `fallback` si no lo atiende o algo falla. */
    respond(document, fallback, provide) {
        if (!this.isSupported(document)) {
            return fallback;
        }

        try {
            return provide(this.documentAnalysisService.analyzeDocument(document));
        } catch (error) {
            this.report(error);
            return fallback;
        }
    }

    /** Un fallo interno queda en el registro; el editor sigue sin esa ayuda. */
    report(error) {
        if (!isDocumentAnalysisCancelled(error)) {
            this.developerLogger.error(formatDeveloperError(error));
        }
    }

    dispose() {
        this.disposed = true;
    }
}
