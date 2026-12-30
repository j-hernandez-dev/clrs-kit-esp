import { SdkProgramReader } from "../../extension/language/SdkProgramReader.js";
import { complexityReportBuilder, presentCostLines } from "../../src/api/host/analysis.js";
import { DiagramDocumentProjection } from "../../src/api/host/visualization.js";
import { CompilationService } from "../../src/compiler/services/CompilationService.js";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";
import { programReader } from "../../test/support/ProgramReader.js";
import { uriOf } from "./EditorReference.mjs";

const compilation = new CompilationService();

/** Quien lee los programas con el compilador en JavaScript. @param {Record<string, string>} files */
export function createReferenceReader(files) {
    const service = new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(files) });

    return { ...programReader, analyze: (sourceCode, options) => service.analyze(sourceCode, options) };
}

/** Quien los lee con `clrs lsp`. @param {{ request: (method: string, params: any) => Promise<any> }} connection */
export const createSdkReader = connection =>
    new SdkProgramReader({ whenSettled: async () => {}, request: (method, params) => connection.request(method, params) });

/**
 * Lo que enseña la extensión de un programa, según quién lo lee: sus errores, su diagrama, lo que se sabe de sus inclusiones,
 * su informe de complejidad, el costo de cada línea y, para los requisitos y el PDF, sus funciones y sus colores.
 *
 * @param {Record<string, string>} files por su ruta. El primero es el documento
 * @param {any} reader
 * @returns {Promise<{ views: any, readingTime: number }>} `readingTime`: lo que tarda en leerse y saberse qué es cada nombre
 */
export async function describeViews(files, reader) {
    const [[path, sourceCode]] = Object.entries(files);
    const document = { uri: uriOf(path), version: 1, sourcePath: path, getText: () => sourceCode };
    const service = new DocumentAnalysisService({
        languageDiagnosticsService: reader, scheduleAnalysis: async () => {},
        analyzeCost: (ast, { semanticModel }) => compilation.analyzeCostAST(ast, semanticModel)
    });
    const start = performance.now();
    const snapshot = await service.analyzeDocumentAsync(document);

    void snapshot.semanticModel;

    const readingTime = performance.now() - start;
    const session = {
        document, version: 1, getSourceOrigin: () => ({ startLine: 1, startColumn: 1 }), isWholeDocument: () => true
    };
    const { presentation, includes } = new DiagramDocumentProjection({ readTree: null }).project(session, sourceCode, snapshot);
    const cost = snapshot.getCostAnalysisResult();
    const { linked } = snapshot;
    const functions = await reader.readFunctions(sourceCode);
    const describeReport = () => {
        const { generatedAt: _generatedAt, ...report } = complexityReportBuilder.build(cost.value, {
            fileName: path, version: 1, ...(linked != null && { rootSourceId: linked.rootId, sourceName: id => linked.sourceName(id) })
        });

        return report;
    };

    return {
        readingTime,
        views: {
            isCorrect: snapshot.ok,
            problems: snapshot.diagnostics.map(({ code, message, location }) => ({ code, message, location: withoutFile(location) })),
            diagram: presentation,
            includes,
            report: cost.ok ? describeReport() : cost.errors.map(({ message }) => message),
            lines: cost.ok ? presentCostLines(snapshot.getDocumentCostAnalysisResult().value) : null,
            functions: sourceCode.split("\n").map((_, index) => functions.findLast(([line]) => line <= index + 1)?.[1] ?? null),
            // Sólo se muestra el código de un programa que se pudo leer.
            words: snapshot.ast == null ? null : await reader.readWords(sourceCode)
        }
    };
}

function withoutFile(location) {
    if (location == null) { return null; }

    const { sourceId: _sourceId, ...place } = location;

    return place;
}
