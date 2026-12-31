import { SdkProgramReader } from "../../extension/language/SdkProgramReader.js";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { DocumentAnalysisSnapshot } from "../../src/language/analysis/DocumentAnalysisSnapshot.js";
import { ProgramAnalysis } from "../../src/language/analysis/ProgramAnalysis.js";
import { DiagramDocumentProjection } from "../../src/diagram/document/DiagramDocumentProjection.js";
import { DiagramSourceEditService } from "../../src/diagram/editing/DiagramSourceEditService.js";
import { DiagramModelProjector } from "../../src/diagram/model/DiagramModelProjector.js";
import { createSemanticModel } from "../../src/semantic/createSemanticModel.js";
import { askSdk } from "./SdkQuestions.js";

/** Un programa que no se puede leer. */
export class UnreadableProgram extends Error {
    constructor(problems) {
        super(problems.map(({ message }) => message).join("\n"));
        this.name = "UnreadableProgram";
        this.problems = problems;
    }
}

/** El árbol de un texto o por qué no se puede leer. */
export function readTree(sourceCode, { isFragment = false } = {}) {
    const { tree, problems } = askSdk("clrs/tree", { text: sourceCode, isFragment });

    return { ast: tree, problems };
}

/** El árbol de un programa que se puede leer. Falla con `UnreadableProgram`. */
export function parseSource(sourceCode, options) {
    const { ast, problems } = readTree(sourceCode, options);

    if (ast == null) { throw new UnreadableProgram(problems); }

    return { ast };
}

/** Lo que usa la extensión para leer programas, con el SDK de las pruebas. */
export const programReader = new SdkProgramReader(/** @type {any} */ ({
    async whenSettled() {},
    async request(method, params) { return askSdk(method, params); }
}));

const uriOf = path => `file://${/^[A-Za-z]:/u.test(path) ? "/" : ""}${path}`;

/**
 * Lo que dice el SDK de un programa de varios archivos.
 *
 * @param {Record<string, string>} files su texto por su ruta; el primero es el documento
 */
export function analyzeFiles(files) {
    const [[main, text]] = Object.entries(files);

    return analyzeText(text, uriOf(main), files);
}

/** Lo mismo con el texto de un documento, que puede estar sin guardar. */
function analyzeText(text, uri, files) {
    const texts = Object.entries(files).map(([file, source]) => [uriOf(file), source]);
    const uris = texts.map(([file]) => file);
    const open = texts.map(([file, source]) =>
        ["textDocument/didOpen", { textDocument: { uri: file, languageId: "clrs-es", version: 1, text: file === uri ? text : source } }]);
    const analysis = new ProgramAnalysis(askSdk("clrs/program", { textDocument: { uri }, text, known: [] }, open));

    // Otro programa puede tener un archivo con el mismo nombre.
    askSdk("clrs/words", { text: "" }, uris.map(uri => ["textDocument/didClose", { textDocument: { uri } }]));

    return analysis;
}

/** El análisis de los documentos, sin esperas entre uno y otro. También lo da en el momento. */
class ImmediateAnalysisService extends DocumentAnalysisService {
    #known = null;

    analyzeDocument(document) {
        const [key, version, sourceCode] = [String(document.uri), document.version ?? null, document.getText()];
        const known = this.#known;

        if (known?.key !== key || known.version !== version || known.sourceCode !== sourceCode) {
            this.#known = new DocumentAnalysisSnapshot({
                key, version, sourceCode, analyzeCost: this.analyzeCost, analysis: this.programReader.analyze(sourceCode, { uri: key })
            });
        }

        return this.#known;
    }
}

/** @param {any} [options] las de `DocumentAnalysisService`. `files` son los demás archivos, por su ruta, o quien los da. */
export function createAnalysisService({ files = {}, analyzeCost = () => null, ...options } = {}) {
    return new ImmediateAnalysisService({
        programReader: { analyze: (sourceCode, { uri }) => analyzeText(sourceCode, uri, typeof files === "function" ? files() : files) },
        analyzeCost, scheduleAnalysis: async () => {}, ...options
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
    const semanticModel = ast == null ? null : createSemanticModel(ast);

    return planFromProjection(
        { ...request, ast, model, syntaxErrors: problems, snapshot: { semanticModel } }, { intent, expectedDocumentVersion });
}
