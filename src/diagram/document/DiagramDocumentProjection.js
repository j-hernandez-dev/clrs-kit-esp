import { tryParseSource } from "../../language/LanguageFrontend.js";
import { createLanguageDiagnostics } from "../../language/diagnostics/LanguageDiagnostic.js";
import { documentAnalysisCancelled } from "../../language/analysis/DocumentAnalysisCancellation.js";
import { DiagramModelProjector } from "../model/DiagramModelProjector.js";
import { freezeDeep } from "../model/DiagramImmutability.js";
import { createDiagramModelPacket } from "../model/DiagramModelPacket.js";
import { shiftSourceLocation } from "../model/DiagramLocations.js";
import { projectDiagramIncludes } from "./DiagramIncludesProjection.js";
import { describeRevisionDrift } from "../model/DiagramRevisionDrift.js";

/** Une un documento/scope del Host con su única proyección por revisión. */
export class DiagramDocumentProjection {
    #captures = new WeakMap();
    // Texto de la última revisión con modelo: la que la vista sigue mostrando.
    #drawn = new WeakMap();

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
        // Las líneas de un fragmento pueden ir a medias: entonces no se inserta ni se elimina.
        const isAligned = session.isAligned?.() ?? (sourceOrigin?.startColumn ?? 1) === 1;
        const previous = this.#captures.get(session);
        const current = () => session.document === rawDocument && rawDocument?.isClosed !== true &&
            (session.version ?? null) === documentVersion &&
            (session.isWholeDocument?.() === true) === wholeDocument && equalOrigin(session.getSourceOrigin(), sourceOrigin);
        if (!current()) { throw documentAnalysisCancelled(); }
        // El análisis también cambia, con el mismo texto, cuando cambia un
        // archivo incluido: la captura vale mientras valga su análisis.
        const snapshot = wholeDocument && rawDocument && this.documentAnalysisService
            ? this.documentAnalysisService.analyzeDocument(rawDocument) : null;
        if (previous && previous.snapshot === snapshot &&
            previous.rawDocument === rawDocument && previous.documentVersion === documentVersion &&
            previous.wholeDocument === wholeDocument && previous.sourceCode === sourceCode && equalOrigin(previous.sourceOrigin, sourceOrigin)) {
            return previous;
        }

        let ast, syntaxErrors, semanticDiagnostics;
        if (snapshot != null) {
            if (snapshot.version !== documentVersion || snapshot.sourceCode !== sourceCode || !current()) {
                throw documentAnalysisCancelled();
            }
            ast = snapshot.ast;
            // Los errores de inclusión, como los semánticos, no impiden dibujar
            // el documento: se muestran junto al diagrama.
            syntaxErrors = snapshot.diagnostics.filter(diagnostic => !isProgramDiagnostic(diagnostic));
            semanticDiagnostics = snapshot.diagnostics.filter(isProgramDiagnostic);
        } else {
            const analyze = () => this.parseFragment(sourceCode, { isFragment: !wholeDocument });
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
                const build = () => freezeDeep(this.modelProjector.build(ast, { sourceCode, sourceOrigin, empty }));
                model = this.#measure("diagram.model", build);
                errors = [];
            } catch (error) {
                errors = createLanguageDiagnostics(error);
            }
        }
        if (!current()) { throw documentAnalysisCancelled(); }
        if (model != null) { this.#drawn.set(session, { sourceCode, sourceOrigin }); }
        const drawn = this.#drawn.get(session);
        const drift = model == null && drawn ? describeRevisionDrift(drawn, { sourceCode, sourceOrigin }) : null;
        const presentation = freezeDeep({
            status: model == null ? "error" : empty ? "idle" : "ready",
            model: model == null ? null : createDiagramModelPacket(model),
            // Las ubicaciones que cruzan el canal ya son absolutas, igual que las de las figuras.
            errors: errors.map(error => toDiagramDiagnostic(error, shiftSourceLocation(error.location, sourceOrigin))),
            semanticDiagnostics: semanticDiagnostics.map(diagnostic =>
                toDiagramDiagnostic(diagnostic, plainLocation(diagnostic.location))),
            ...(drift && { drift })
        });
        const capture = Object.freeze({ rawDocument, documentVersion, sourceCode, sourceOrigin, wholeDocument, isAligned,
            // El resto del archivo de un fragmento: también debe seguir siendo válido.
            surroundings: session.getSurroundings?.() ?? null, ast, syntaxErrors: Object.freeze([...syntaxErrors]), model, presentation, snapshot,
            includes: projectDiagramIncludes(snapshot, sourceCode) });
        this.#captures.set(session, capture);
        return capture;
    }

    #measure(stage, operation) {
        return typeof this.performanceMonitor?.measure === "function"
            ? this.performanceMonitor.measure(stage, operation) : operation();
    }
}

/**
 * Solo los campos del protocolo de la vista: los datos de una corrección,
 * las ubicaciones relacionadas o el archivo de origen no cruzan el canal.
 */
function toDiagramDiagnostic(diagnostic, location) {
    return {
        code: diagnostic.code,
        message: diagnostic.message,
        phase: diagnostic.phase,
        severity: diagnostic.severity,
        location
    };
}

function isProgramDiagnostic({ phase }) {
    return phase === "semantic" || phase === "link";
}

function plainLocation(location) {
    if (location?.startLine == null) {
        return null;
    }

    return {
        startLine: location.startLine,
        startColumn: location.startColumn,
        endLine: location.endLine ?? location.startLine,
        endColumn: location.endColumn ?? location.startColumn
    };
}

function equalOrigin(left, right) {
    return (left?.startLine ?? 1) === (right?.startLine ?? 1) && (left?.startColumn ?? 1) === (right?.startColumn ?? 1);
}
