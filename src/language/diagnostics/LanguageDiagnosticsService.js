import { LanguageError } from "../../errors/LanguageError.js";
import { LanguageAnalysis } from "../analysis/LanguageAnalysis.js";
import { createLanguageDiagnostics } from "./LanguageDiagnostic.js";

export { createLanguageDiagnostics, LanguageDiagnosticSeverity } from "./LanguageDiagnostic.js";

/** Proyecta diagnósticos sin conocer el editor, la transpilación ni el runtime. */
export class LanguageDiagnosticsService {

    constructor(options = {}) {
        this.languageAnalysis = options.languageAnalysis ?? new LanguageAnalysis(options);
    }

    analyze(sourceCode, { signal } = {}) {
        let frontend = null;

        try {
            signal?.throwIfAborted();
            frontend = this.languageAnalysis.parse(sourceCode);
            signal?.throwIfAborted();
            const semanticModel = this.languageAnalysis.analyzeAST(frontend.ast);
            signal?.throwIfAborted();

            return Object.freeze({
                ok: true,
                diagnostics: Object.freeze([]),
                frontend,
                semanticModel
            });
        } catch (error) {
            signal?.throwIfAborted();
            if (!(error instanceof LanguageError) || error.audience === "developer") {
                throw error;
            }

            return Object.freeze({
                ok: false,
                diagnostics: createLanguageDiagnostics(error),
                frontend,
                semanticModel: null
            });
        }
    }

    diagnose(sourceCode) {
        return this.analyze(sourceCode).diagnostics;
    }
}
