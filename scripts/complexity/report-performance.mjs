// Medición local repetible. No usa tiempos como criterios de aprobación.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { complexityReferenceCatalog } from "../../test/fixtures/complexity-reference-catalog.js";
import { complexityTransferCatalog } from "../../test/fixtures/complexity-transfer-catalog.js";
import { summarizePerformance } from "../../test/support/ComplexityQualityMetrics.js";
import { withLibraries } from "../../test/support/LibraryPrograms.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { complexityReportBuilder } from "../../src/complex/report/ComplexityReportBuilder.js";

const { values } = parseArgs({ options: { json: { type: "boolean" } } });
const catalog = [...complexityReferenceCatalog, ...complexityTransferCatalog];
const cases = [
    "linear-search", "binary-search", "matrix-multiplication", "merge-sort",
    "quicksort", "heapsort", "bfs-adjacency-matrix", "knapsack-01",
    "recursive-gcd", "permutations", "edit-distance", "divisor-totals"
].map(id => {
    const { source } = catalog.find(item => item.id === id);
    return { id, source: withLibraries(source) };
});
const analysis = [];
const presentation = [];
const outputs = new Map();
const rounds = 3;
for (let round = 0; round <= rounds; round++) {
    for (const { id, source } of cases) {
        const { ast } = parseSource(source);
        new SemanticAnalyzer().analyze(ast);
        const start = performance.now();
        const cost = new CostAnalysisVisitor().costAnalysis(ast);
        const ready = performance.now();
        const { functions } = complexityReportBuilder.build(cost);
        const payload = JSON.stringify(functions);
        const end = performance.now();
        if (round === 0) {
            outputs.set(id, payload);
        } else {
            assert.ok(outputs.get(id) === payload, "Informe no reproducible: " + id);
            analysis.push({ id, ms: ready - start });
            presentation.push({ id, ms: end - ready });
        }
    }
}

const result = {
    node: process.version, platform: process.platform, rounds, programs: outputs.size,
    analysis: summarizePerformance(analysis),
    presentation: summarizePerformance(presentation),
    bytes: Object.fromEntries(Array.from(outputs, ([id, payload]) => [id, Buffer.byteLength(payload)]))
};
if (values.json) {
    console.log(JSON.stringify(result));
} else {
    console.log("CLRS · " + outputs.size + " programas · 1 calentamiento y " + rounds + " rondas · " + result.node);
    for (const [label, stage] of [["Análisis", result.analysis], ["Informe y JSON", result.presentation]]) {
        console.log(label + " · total " + stage.totalMs.toFixed(1) + " ms · p50 " + stage.medianMs.toFixed(2)
            + " ms · p95 " + stage.p95Ms.toFixed(2) + " ms · máximo " + stage.maxMs.toFixed(2)
            + " ms (" + stage.slowest + ")");
    }
}
