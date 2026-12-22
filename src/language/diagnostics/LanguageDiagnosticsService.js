import { LanguageError } from "../../errors/LanguageError.js";
import { IncludeError } from "../../errors/IncludeError.js";
import { SemanticError } from "../../errors/SemanticError.js";
import { firstFileInclude, includesFiles } from "../../ast/core/IncludeNode.js";
import { includeProblem } from "../../semantic/IncludeValidation.js";
import { LanguageAnalysis } from "../analysis/LanguageAnalysis.js";
import { linkProgram } from "../linking/ProgramLinker.js";
import { analyzeLinkedSemantics } from "../linking/LinkedSemantics.js";
import { createLanguageDiagnostics } from "./LanguageDiagnostic.js";

export { createLanguageDiagnostics, LanguageDiagnosticSeverity } from "./LanguageDiagnostic.js";

const NO_DEPENDENCIES = Object.freeze([]);

/**
 * Proyecta diagnósticos sin conocer el editor, la transpilación ni el runtime.
 *
 * Un documento que incluye archivos se analiza como programa enlazado:
 * hace falta su ruta y un resolutor de fuentes (`sourceResolver`) que lea los
 * archivos incluidos. El resultado indica de qué archivos depende.
 */
export class LanguageDiagnosticsService {

    constructor(options = {}) {
        this.languageAnalysis = options.languageAnalysis ?? new LanguageAnalysis(options);
        this.sourceResolver = options.sourceResolver ?? null;
    }

    /**
     * @param {string} sourceCode
     * @param {{ signal?: AbortSignal, sourcePath?: string|null }} [options]
     */
    analyze(sourceCode, { signal, sourcePath = null } = {}) {
        let frontend = null;

        try {
            signal?.throwIfAborted();
            frontend = this.languageAnalysis.parse(sourceCode);
            signal?.throwIfAborted();

            if (includesFiles(frontend.ast)) {
                return this.analyzeLinked(sourceCode, frontend, { signal, sourcePath });
            }

            const semanticModel = this.languageAnalysis.analyzeAST(frontend.ast);
            signal?.throwIfAborted();

            return Object.freeze({
                ok: true,
                diagnostics: Object.freeze([]),
                frontend,
                semanticModel,
                linked: null,
                dependencies: NO_DEPENDENCIES
            });
        } catch (error) {
            signal?.throwIfAborted();
            if (!(error instanceof LanguageError) || error.audience === "developer") {
                throw error;
            }

            return failure(createLanguageDiagnostics(error), frontend);
        }
    }

    /**
     * Los errores aparecen en el documento: los de los archivos incluidos,
     * en su línea `incluir`, con la ubicación real como relacionada.
     */
    analyzeLinked(sourceCode, frontend, { signal, sourcePath }) {
        const first = firstFileInclude(frontend.ast);

        if (typeof sourcePath !== "string" || sourcePath === "") {
            return this.unlinkable(frontend, IncludeError.unsaved(first.path));
        }

        if (this.sourceResolver == null) {
            return this.unlinkable(frontend, IncludeError.unavailable(first.path));
        }

        const linked = linkProgram({
            sourceId: sourcePath,
            sourceCode,
            resolver: this.sourceResolver
        });
        signal?.throwIfAborted();

        const semantics = analyzeLinkedSemantics(linked, {
            semanticAnalyzer: this.languageAnalysis.semanticAnalyzer
        });
        signal?.throwIfAborted();

        return Object.freeze({
            ok: semantics.ok,
            diagnostics: Object.freeze(
                semantics.errors.flatMap(error => createLanguageDiagnostics(error))
            ),
            frontend: linked.root?.frontend ?? frontend,
            semanticModel: semantics.ok ? semantics.semanticModel : null,
            linked,
            dependencies: Object.freeze(linked.dependencies)
        });
    }

    /**
     * Sin poder enlazar, se informa por qué y, antes, las rutas mal escritas
     * de la cabecera: son errores del propio documento.
     */
    unlinkable(frontend, reason) {
        const pathErrors = frontend.ast.includes.flatMap(include => {
            const problem = includeProblem(include.path?.value);

            return problem == null
                ? []
                : [SemanticError.invalidIncludePath(include.path, { reason: problem, path: include.path.value })];
        });

        return failure(
            Object.freeze([...pathErrors, reason].flatMap(error => createLanguageDiagnostics(error))),
            frontend
        );
    }

    diagnose(sourceCode, options = {}) {
        return this.analyze(sourceCode, options).diagnostics;
    }
}

function failure(diagnostics, frontend) {
    return Object.freeze({
        ok: false,
        diagnostics,
        frontend,
        semanticModel: null,
        linked: null,
        dependencies: NO_DEPENDENCIES
    });
}
