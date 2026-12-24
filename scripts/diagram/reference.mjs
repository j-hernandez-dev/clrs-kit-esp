import { createHash } from "node:crypto";
import { DocumentAnalysisService } from "../../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../../src/language/diagnostics/LanguageDiagnosticsService.js";
import { DiagramDocumentProjection } from "../../src/diagram/document/DiagramDocumentProjection.js";
import { createVisualizationMessage } from "../../src/api/shared/webview.js";
import { getDiagramNodes, getDiagramEdges } from "../../src/api/shared/visualization.js";
import { generateDiagram } from "../../frontend/src/builders/DiagramGenerator.js";
import { getTheme } from "../../frontend/src/themes/ThemeManager.js";

export const digest = value => createHash("sha256").update(value).digest("hex");

// Rango más próximo: sin interpolar un tiempo que nunca se observó.
export function summarize(samples) {
    if (!samples.length) { throw new Error("Sin muestras."); }
    const keys = Object.keys(samples[0]);
    if (!keys.length || samples.some(row => Object.keys(row).length !== keys.length ||
        keys.some(key => !Number.isFinite(row[key])))) {
        throw new Error("Métricas incompletas o no finitas.");
    }
    return Object.fromEntries(keys.map(key => {
        const values = samples.map(row => row[key]).sort((a, b) => a - b);
        return [key, [0.5, 0.95].map(q => Number(values[Math.ceil(q * values.length) - 1].toFixed(3)))];
    }));
}

// Una sesión nueva por muestra: no comparar un acierto de caché con una construcción.
export function projectCase(item) {
    const document = { uri: "file:///benchmark.clrs", version: 1, getText: () => item.source };
    const session = { document, version: 1, getSource: document.getText,
        getSourceOrigin: () => ({ startLine: 1, startColumn: 1 }), isWholeDocument: () => true };
    const analysis = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost() { throw new Error("El diagrama no debe calcular el costo."); }
    });
    const projection = new DiagramDocumentProjection({ documentAnalysisService: analysis });
    try {
        const start = performance.now();
        const snapshot = analysis.analyzeDocument(document);
        const analyzed = performance.now();
        const capture = projection.read(session);
        const projected = performance.now();
        if (!capture.model || snapshot.diagnostics.length || capture.snapshot !== snapshot) {
            throw new Error(item.id + ": " + JSON.stringify(snapshot.diagnostics.slice(0, 2)));
        }
        const packet = JSON.stringify(createVisualizationMessage("diagram", "host_to_webview", {
            type: "diagram-model", projection: capture.presentation, sourceOrigin: capture.sourceOrigin,
            documentVersion: 1, wholeDocument: true, selection: null
        }));
        const encoded = performance.now();
        const { model } = capture;
        const nodes = getDiagramNodes(model);
        const edges = getDiagramEdges(model);
        const diagram = generateDiagram({ ...model, direction: item.direction, theme: getTheme().theme });
        return {
            packet, model,
            input: {
                id: item.id, sourceSha256: digest(item.source), sourceUnits: item.source.length,
                modelSha256: digest(JSON.stringify(capture.presentation.model)),
                nodes: nodes.length, edges: edges.length, groups: model.subgraphs?.length ?? 0,
                packetBytes: Buffer.byteLength(packet), definitionUnits: diagram.length
            },
            times: { analysisMs: analyzed - start, projectionMs: projected - analyzed, encodeMs: encoded - projected }
        };
    } finally {
        analysis.dispose();
    }
}
