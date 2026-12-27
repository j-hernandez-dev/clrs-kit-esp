import { createExampleInsertionIntent } from "./support/DiagramExamples.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { parseSource, tryParseSource } from "../src/language/LanguageFrontend.js";
import { DiagramDocumentProjection } from "../src/diagram/document/DiagramDocumentProjection.js";
import { DiagramSourceEditService } from "../src/diagram/editing/DiagramSourceEditService.js";
import { DiagramModelProjector } from "../src/diagram/model/DiagramModelProjector.js";
import { getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { getDiagramEdges } from "../src/diagram/model/DiagramEditableIdentity.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { DiagramGenerationError } from "../src/errors/DiagramGenerationError.js";
import { DiagramModelStore } from "../frontend/src/state/DiagramModelStore.js";
import { createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft, createDiagramNodeEditIntent } from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { createDiagramInsertionDraft } from "../frontend/src/editor/DiagramInsertionEditorModel.js";

function documentSession(sourceCode, { version = 4, origin = { startLine: 1, startColumn: 1 }, wholeDocument = true } = {}) {
    const document = { uri: "file:///programa.clrs", version, getText: () => sourceCode };
    return { document, get version() { return document.version; }, getSource: () => document.getText(),
        getSourceOrigin: () => ({ ...origin }), isWholeDocument: () => wholeDocument };
}

function hostMessage(capture) {
    return createVisualizationMessage("diagram", "host_to_webview", { type: "diagram-model", projection: capture.presentation,
        sourceOrigin: capture.sourceOrigin, documentVersion: capture.documentVersion, wholeDocument: capture.wholeDocument, selection: null });
}

function decode(wire) { return decodeVisualizationMessage("diagram", "host_to_webview", JSON.parse(JSON.stringify(wire))); }

function updateBoolean(model, value = "FALSO") {
    const node = getDiagramNodes(model).find(node => node.identity?.figure === "assignment");
    return createDiagramNodeEditIntent(updateDiagramNodeEditorDraft(createDiagramNodeEditorDraft(node), "expression", value));
}

test("una revisión completa reutiliza el AST documental y sólo analiza el texto candidato al editar", () => {
    const document = documentSession("Principal()\n    activo = VERDAD\n    escribir activo");
    const language = new LanguageDiagnosticsService();
    const calls = { analysis: 0, models: 0, candidates: 0 };
    const documentAnalysisService = new DocumentAnalysisService({
        languageDiagnosticsService: { analyze(source) { calls.analysis += 1; return language.analyze(source); } },
        analyzeCost() { assert.fail("El diagramador no calcula costo."); }
    });
    const snapshot = documentAnalysisService.analyzeDocument(document.document);
    const projector = new DiagramModelProjector();
    const service = new DiagramDocumentProjection({ documentAnalysisService,
        modelProjector: { build(ast, options) { calls.models += 1; return projector.build(ast, options); } },
        parseFragment() { assert.fail("La revisión completa no se vuelve a analizar como fragmento."); } });
    const capture = service.read(document);
    assert.equal(capture.ast, snapshot.ast);
    assert.equal(service.read(document), capture);
    assert.equal(capture.presentation.status, "ready");

    const store = new DiagramModelStore();
    const packet = hostMessage(capture);
    assert.equal(Object.hasOwn(packet.payload, "source"), false);
    assert.equal(Object.hasOwn(packet.payload, "ast"), false);
    const received = store.acceptProjection(decode(packet));
    assert.equal(store.acceptProjection(decode(packet)), received);
    assert.ok(Object.isFrozen(received.model));
    const intent = updateBoolean(received.model);
    assert.equal(intent.source.location.startLine, 2);
    assert.equal(intent.source.location.startColumn, 5);
    const editor = new DiagramSourceEditService({ parse(source) {
        calls.candidates += 1;
        assert.match(source, /activo = FALSO/u);
        return parseSource(source);
    } });
    assert.throws(() => editor.planFromProjection(capture, { intent, expectedDocumentVersion: 3 }), { code: "CLRS_DIAGRAM_EDIT_STALE_DOCUMENT" });
    assert.throws(() => editor.planFromProjection(capture, { intent: { ...intent, nodeId: "N999" }, expectedDocumentVersion: 4 }),
        { code: "CLRS_DIAGRAM_EDIT_ENTITY_NOT_FOUND" });
    const plan = editor.planFromProjection(capture, { intent, expectedDocumentVersion: 4 });
    assert.deepEqual(plan.edits.map(({ expectedText, newText }) => ({ expectedText, newText })),
        [{ expectedText: "VERDAD", newText: "FALSO" }]);
    assert.deepEqual(calls, { analysis: 1, models: 1, candidates: 1 });
    documentAnalysisService.dispose();
});

test("el fragmento comparte su AST entre proyección y edición sin confundir sus coordenadas con las del archivo", () => {
    let fragmentParses = 0;
    const session = documentSession("activo = VERDAD", { wholeDocument: false, origin: { startLine: 7, startColumn: 5 } });
    const projection = new DiagramDocumentProjection({ documentAnalysisService: { analyzeDocument() { assert.fail("Analizó el archivo en lugar del fragmento."); } },
        parseFragment(source) { fragmentParses += 1; return tryParseSource(source); } });
    const capture = projection.read(session);
    assert.equal(projection.read(session), capture);
    assert.equal(fragmentParses, 1);
    const intent = updateBoolean(capture.model);
    assert.equal(intent.source.location.startLine, 7);
    assert.equal(intent.source.location.startColumn, 5);
    assert.deepEqual(capture.presentation.semanticDiagnostics, []);
    const plan = new DiagramSourceEditService().planFromProjection(capture, { intent, expectedDocumentVersion: session.version });
    assert.deepEqual(plan.sourceOrigin, { startLine: 7, startColumn: 5 });
    assert.deepEqual(plan.edits, [{ startOffset: 9, endOffset: 15, expectedText: "VERDAD", newText: "FALSO" }]);
});

test("el modelo conserva un AST utilizable con un error semántico y el visor rechaza modelos atrasados", () => {
    const language = new LanguageDiagnosticsService();
    const analysis = new DocumentAnalysisService({ languageDiagnosticsService: language, analyzeCost() {} });
    const doc = documentSession('escribir ausente');
    const service = new DiagramDocumentProjection({ documentAnalysisService: analysis });
    const first = service.read(doc);
    assert.equal(first.presentation.status, "ready");
    assert.ok(first.presentation.semanticDiagnostics.some(diagnostic => diagnostic.phase === "semantic"));
    const store = new DiagramModelStore();
    const initial = store.acceptProjection(decode(hostMessage(first)));
    doc.document.version += 1;
    doc.document.getText = () => "si";
    const invalid = store.acceptProjection(decode(hostMessage(service.read(doc))));
    assert.equal(invalid.status, "error");
    assert.ok(invalid.errors.length > 0);
    assert.equal(invalid.model, initial.model);
    assert.equal(store.acceptProjection(decode(hostMessage(first))), invalid);
    analysis.dispose();
});

test("la revisión vacía admite insertar desde Inicio a Fin con una identidad restaurada", () => {
    const capture = new DiagramDocumentProjection().read(documentSession(""));
    assert.equal(capture.presentation.status, "idle");
    const store = new DiagramModelStore();
    const state = store.acceptProjection(decode(hostMessage(capture)));
    const edge = getDiagramEdges(state.model)[0];
    const intent = createExampleInsertionIntent(createDiagramInsertionDraft(edge));
    const plan = new DiagramSourceEditService().planFromProjection(capture, { intent, expectedDocumentVersion: 4 });
    assert.equal(plan.edits[0].startOffset, 0);
    assert.equal(plan.edits[0].expectedText, "");
    assert.ok(parseSource(plan.edits[0].newText).ast.statements.length > 0);
});

test("un fallo al construir el dibujo llega a la vista como un error del diagrama", () => {
    const failure = DiagramGenerationError.unsupportedNode({ type: "Desconocido", location: null });
    const projection = new DiagramDocumentProjection({ modelProjector: { build() { throw failure; } } });
    const { model, presentation } = projection.read(documentSession("dato = 1"));
    assert.equal(model, null);
    assert.equal(presentation.status, "error");
    assert.deepEqual(presentation.errors.map(({ code, phase }) => [code, phase]), [[failure.code, "diagram"]]);
});

test("el contrato descarta IDs o aristas que no pertenezcan al modelo", () => {
    const capture = new DiagramDocumentProjection().read(documentSession("dato = VERDAD"));
    const wire = hostMessage(capture);
    const wrongEdge = structuredClone(wire);
    const edge = wrongEdge.payload.projection.model.edges[0];
    edge.target = "N999";
    edge.identity.targetNodeId = edge.target;
    assert.throws(() => decode(wrongEdge), { code: "WEBVIEW_PAYLOAD" });
    const wrongNode = structuredClone(wire);
    wrongNode.payload.projection.model.nodes[0].identity.modelId = "N999";
    assert.throws(() => decode(wrongNode), { code: "WEBVIEW_PAYLOAD" });
});
