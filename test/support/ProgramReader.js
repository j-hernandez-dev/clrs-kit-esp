import { createLanguageDiagnostics } from "../../src/language/diagnostics/LanguageDiagnostic.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { NameKind, SourceReading } from "../../src/language/intelligence/SourceReading.js";
import { tokenizeSource, tryParseSource } from "../../src/language/LanguageFrontend.js";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { DiagramDocumentProjection } from "../../src/diagram/document/DiagramDocumentProjection.js";
import { DiagramSourceEditService } from "../../src/diagram/editing/DiagramSourceEditService.js";
import { DiagramModelProjector } from "../../src/diagram/model/DiagramModelProjector.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";

/** El árbol de un texto o por qué no se puede leer, con el compilador en JavaScript. */
export function readTree(sourceCode, options) {
    const { value, errors } = tryParseSource(sourceCode, options);

    return { ast: value?.ast ?? null, problems: errors.flatMap(createLanguageDiagnostics) };
}

/**
 * Lo que la extensión pregunta a CLRS SDK para sus diagramas, requisitos e informes, contestado con el compilador en JavaScript.
 * Que el SDK contesta lo mismo se comprueba en `sdk.programs.test.js`.
 */
export const programReader = Object.freeze({
    async readTree(sourceCode, options) {
        return readTree(sourceCode, options);
    },

    async readFunctions(sourceCode) {
        const reading = new SourceReading(sourceCode);

        return sourceCode.split("\n").map((_, index) => {
            const declared = reading.functionAt(index + 1);
            const name = declared?.kind === NameKind.METHOD ? `${declared.owner.name}.${declared.name}` : declared?.name;

            return [index + 1, name ?? null];
        });
    },

    async readWords(sourceCode) {
        const tokens = tokenizeSource(sourceCode);
        let open = 0;

        return tokens.flatMap((token, index) => {
            const next = tokens[index + 1];
            // Un paréntesis en la línea siguiente es de otra instrucción, salvo que ya haya uno abierto.
            const isCalled = next?.tokenType.name === "LParen" && (open > 0 || next.startLine === token.startLine);
            const kind = wordKind(token, isCalled);

            open += { LParen: 1, LBracket: 1, RParen: -1, RBracket: -1 }[token.tokenType.name] ?? 0;

            return kind == null ? [] : [[token.startLine, token.startColumn, token.image.length, kind]];
        });
    }
});

function wordKind({ tokenType: { name }, image }, isCalled) {
    switch (name) {
        case "StringLiteral": return "string";
        case "NumberLiteral":
        case "ScientificLiteral": return "number";
        case "Identifier": return isCalled ? "function" : null;
        default: return /^\p{L}/u.test(image) ? "keyword" : null;
    }
}

/** El análisis de los documentos, sin esperas entre uno y otro. */
export function createAnalysisService({ sourceResolver = null, analyzeCost = () => null, ...options } = {}) {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver }), analyzeCost, scheduleAnalysis: async () => {}, ...options
    });
}

/**
 * El diagrama de un documento, sin esperar: lo que se lee ya está aquí. Con un servicio de análisis, usa el suyo.
 *
 * @param {any} session
 * @param {any} [options] las de `DiagramDocumentProjection`, o una proyección que ya existe
 */
export function readProjection(session, options = {}) {
    const projection = options instanceof DiagramDocumentProjection ? options : new DiagramDocumentProjection({ readTree, ...options });
    const sourceCode = session.getSource();
    const wholeDocument = session.isWholeDocument?.() === true;
    const analysis = projection.documentAnalysisService ?? createAnalysisService();
    const document = typeof session.document?.getText === "function" ? session.document
        : { uri: "file:///p/main.clrs", version: session.version, getText: () => sourceCode };

    return projection.project(session, sourceCode, wholeDocument
        ? analysis.analyzeDocument(document)
        : readTree(sourceCode, { isFragment: true }));
}

/** El plan de una edición, después de leer lo que quedaría. */
export function planFromProjection(capture, request) {
    const { sources, complete } = new DiagramSourceEditService().prepare(capture, request);

    return complete(sources.map(({ sourceCode, isFragment }) => readTree(sourceCode, { isFragment })));
}

/** Planifica una edición sin un documento abierto: dibuja el programa para encontrar sus figuras. */
export function planEdit({ intent, expectedDocumentVersion, ...request }) {
    const { sourceCode, sourceOrigin = null, wholeDocument = false } = request;
    const { ast, problems } = readTree(sourceCode, { isFragment: !wholeDocument });
    const model = ast == null ? null : new DiagramModelProjector().build(ast, { sourceCode, sourceOrigin, empty: sourceCode.trim() === "" });
    const semanticModel = ast == null ? null : new SemanticAnalyzer().collect(ast).model;

    return planFromProjection(
        { ...request, ast, model, syntaxErrors: problems, snapshot: { semanticModel } }, { intent, expectedDocumentVersion });
}
