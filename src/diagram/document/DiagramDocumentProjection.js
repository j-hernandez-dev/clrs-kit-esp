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

    /**
     * @param {{
     *   documentAnalysisService?: import("../../language/analysis/DocumentAnalysisService.js").DocumentAnalysisService|null,
     *   readTree: (sourceCode: string, options: { isFragment: boolean }) => Promise<{ ast: any|null, problems: readonly any[] }>,
     *   modelProjector?: DiagramModelProjector, performanceMonitor?: any
     * }} options `readTree` lee unas líneas, que no son un programa completo.
     */
    constructor({ documentAnalysisService = null, readTree, modelProjector = new DiagramModelProjector(), performanceMonitor = null }) {
        this.documentAnalysisService = documentAnalysisService;
        this.modelProjector = modelProjector;
        this.readTree = readTree;
        this.performanceMonitor = performanceMonitor;
    }

    /** Falla si mientras se lee el documento cambia: su revisión ya no es ésta. */
    async read(session, sourceCode = session.getSource()) {
        const revision = observe(session, sourceCode);
        const requireCurrent = () => {
            if (!isCurrent(session, revision)) { throw documentAnalysisCancelled(); }
        };

        requireCurrent();

        const { rawDocument, wholeDocument } = revision;
        const snapshot = wholeDocument && rawDocument && this.documentAnalysisService
            ? await this.documentAnalysisService.analyzeDocumentAsync(rawDocument) : null;

        requireCurrent();

        const known = this.#find(session, revision, snapshot);

        if (known !== null) { return known; }

        const reading = snapshot ??
            await this.#measure("diagram.fragment.syntax", () => this.readTree(sourceCode, { isFragment: !wholeDocument }));

        requireCurrent();

        return this.project(session, sourceCode, reading);
    }

    /**
     * Dibuja una revisión que ya se leyó.
     *
     * @param {any} session
     * @param {string} sourceCode
     * @param {any} reading el análisis del documento completo o, de un fragmento, `{ ast, problems }`: su árbol o por qué no se puede leer
     */
    project(session, sourceCode, reading) {
        const { rawDocument, documentVersion, sourceOrigin, wholeDocument } = observe(session, sourceCode);
        // Un fragmento fuera de su contexto no valida ámbitos completos.
        const snapshot = reading.diagnostics === undefined ? null : reading;

        if (snapshot !== null && (snapshot.version !== documentVersion || snapshot.sourceCode !== sourceCode)) {
            throw documentAnalysisCancelled();
        }

        const { ast } = reading;
        const problems = snapshot === null ? reading.problems : snapshot.diagnostics;
        // Los errores de un programa que se pudo leer no impiden dibujarlo: se muestran junto al diagrama.
        const [syntaxErrors, semanticDiagnostics] = ast == null ? [problems, []] : [[], problems];
        // Las líneas de un fragmento pueden ir a medias: entonces no se inserta ni se elimina.
        const isAligned = session.isAligned?.() ?? (sourceOrigin?.startColumn ?? 1) === 1;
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

    /** Lo que ya se dibujó, si vale. El análisis también cambia, con el mismo texto, cuando cambia un archivo incluido. */
    #find(session, { rawDocument, documentVersion, sourceCode, sourceOrigin, wholeDocument }, snapshot) {
        const known = this.#captures.get(session);

        return known !== undefined && known.snapshot === snapshot && known.rawDocument === rawDocument &&
            known.documentVersion === documentVersion && known.wholeDocument === wholeDocument &&
            known.sourceCode === sourceCode && equalOrigin(known.sourceOrigin, sourceOrigin) ? known : null;
    }

    #measure(stage, operation) {
        return typeof this.performanceMonitor?.measure === "function"
            ? this.performanceMonitor.measure(stage, operation) : operation();
    }
}

/** Qué se ve de un documento en este momento. */
function observe(session, sourceCode) {
    return {
        rawDocument: session.document,
        documentVersion: session.version ?? null,
        sourceCode,
        sourceOrigin: session.getSourceOrigin() ?? null,
        wholeDocument: session.isWholeDocument?.() === true
    };
}

function isCurrent(session, { rawDocument, documentVersion, sourceOrigin, wholeDocument }) {
    return session.document === rawDocument && rawDocument?.isClosed !== true && (session.version ?? null) === documentVersion &&
        (session.isWholeDocument?.() === true) === wholeDocument && equalOrigin(session.getSourceOrigin(), sourceOrigin);
}

/**
 * Solo los campos del protocolo de la vista: los datos de una corrección,
 * las ubicaciones relacionadas o el archivo de origen no cruzan el canal.
 */
function toDiagramDiagnostic(diagnostic, location) {
    return {
        code: diagnostic.code,
        message: diagnostic.message,
        location
    };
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
