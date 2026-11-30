import { tryParseSource } from "../../language/LanguageFrontend.js";
import { createLanguageDiagnostics } from "../../language/diagnostics/LanguageDiagnostic.js";
import { documentAnalysisCancelled } from "../../language/analysis/DocumentAnalysisCancellation.js";
import { DiagramModelProjector } from "../model/DiagramModelProjector.js";
import { createDiagramModelPacket, freezeDiagramModel } from "../model/DiagramModelPacket.js";
import { shiftSourceLocation } from "../model/DiagramLocations.js";

/** Une un documento/scope del Host con su única proyección por revisión. */
export class DiagramDocumentProjection {
    #captures = new WeakMap();

    constructor({ documentAnalysisService = null, modelProjector = new DiagramModelProjector(), parseFragment = tryParseSource,
        performanceMonitor = null } = {}) {
        this.documentAnalysisService = documentAnalysisService;
        this.modelProjector = modelProjector;
        this.parseFragment = parseFragment;
        this.performanceMonitor = performanceMonitor;
    }

    read(session, sourceCode = session.getSource()) {
        const rawDocument = session.document;
        const documentVersion = session.version ?? null;
        const sourceOrigin = session.getSourceOrigin() ?? null;
        const wholeDocument = session.isWholeDocument?.() === true;
        const previous = this.#captures.get(session);
        const current = () => session.document === rawDocument && rawDocument?.isClosed !== true &&
            (session.version ?? null) === documentVersion &&
            (session.isWholeDocument?.() === true) === wholeDocument && equalOrigin(session.getSourceOrigin(), sourceOrigin);
        if (!current()) { throw documentAnalysisCancelled(); }
        if (previous && previous.rawDocument === rawDocument && previous.documentVersion === documentVersion &&
            previous.wholeDocument === wholeDocument && previous.sourceCode === sourceCode && equalOrigin(previous.sourceOrigin, sourceOrigin)) {
            return previous;
        }

        let ast, syntaxErrors, semanticDiagnostics;
        if (wholeDocument && rawDocument && this.documentAnalysisService) {
            const snapshot = this.documentAnalysisService.analyzeDocument(rawDocument);
            if (snapshot.version !== documentVersion || snapshot.sourceCode !== sourceCode || !current()) {
                throw documentAnalysisCancelled();
            }
            ast = snapshot.ast;
            syntaxErrors = snapshot.diagnostics.filter(diagnostic => diagnostic.phase !== "semantic");
            semanticDiagnostics = snapshot.diagnostics.filter(diagnostic => diagnostic.phase === "semantic");
        } else {
            const analyze = () => this.parseFragment(sourceCode);
            const syntax = this.#measure("diagram.fragment.syntax", analyze);
            ast = syntax.value?.ast ?? null;
            syntaxErrors = syntax.ok ? [] : syntax.errors.flatMap(createLanguageDiagnostics);
            // Un fragmento fuera de su contexto no valida ámbitos completos.
            semanticDiagnostics = [];
        }

        const empty = sourceCode.trim() === "";
        let model = null;
        let errors = syntaxErrors;
        if (ast != null || empty) {
            try {
                const build = () => freezeDiagramModel(this.modelProjector.build(ast, { sourceOrigin, empty }));
                model = this.#measure("diagram.model", build);
                errors = [];
            } catch (error) {
                errors = createLanguageDiagnostics(error);
            }
        }
        if (!current()) { throw documentAnalysisCancelled(); }
        const presentation = freezeDiagramModel({
            status: model == null ? "error" : empty ? "idle" : "ready",
            model: model == null ? null : createDiagramModelPacket(model),
            // Las ubicaciones que cruzan el canal ya son absolutas, igual que las de las figuras.
            errors: errors.map(error => ({ ...error, location: shiftSourceLocation(error.location, sourceOrigin) })),
            semanticDiagnostics
        });
        const capture = Object.freeze({ rawDocument, documentVersion, sourceCode, sourceOrigin, wholeDocument,
            ast, syntaxErrors: Object.freeze([...syntaxErrors]), model, presentation });
        this.#captures.set(session, capture);
        return capture;
    }

    #measure(stage, operation) {
        return typeof this.performanceMonitor?.measure === "function"
            ? this.performanceMonitor.measure(stage, operation) : operation();
    }
}

function equalOrigin(left, right) {
    return (left?.startLine ?? 1) === (right?.startLine ?? 1) && (left?.startColumn ?? 1) === (right?.startColumn ?? 1);
}
