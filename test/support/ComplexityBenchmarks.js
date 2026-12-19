import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { complexityReferenceCatalog } from "../fixtures/complexity-reference-catalog.js";
import { complexityVariantsCatalog } from "../fixtures/complexity-variants-catalog.js";
import { complexityCoverageMatrix } from "../fixtures/complexity-coverage-matrix.js";
import { complexityAuditControls } from "../fixtures/complexity-audit-controls.js";
import { analyzeCoverageCase } from "./ComplexityAnalysis.js";
import { evaluateReferenceCatalog } from "./ComplexityReferenceEvaluation.js";
import { assertCatalogPrecision } from "./ComplexityPrecisionContract.js";
import {
    summarizeGeneralization, summarizePerformance, summarizeQuality, summarizeTermination
} from "./ComplexityQualityMetrics.js";
import { complexityTransferCatalog } from "../fixtures/complexity-transfer-catalog.js";

// La campaña y el informe de calidad comparten la evaluación real y los
// mismos controles por escenario. Nunca se regenera una línea base aquí.
export async function evaluateBenchmarks({ transfer = false } = {}) {
    const samples = [];
    function analyzeCost(ast, id) {
        const initial = process.memoryUsage().heapUsed;
        const start = performance.now();
        const report = new CostAnalysisVisitor().costAnalysis(ast);
        const ms = performance.now() - start;
        samples.push({ id, ms, heapDeltaBytes: process.memoryUsage().heapUsed - initial });
        return report;
    }

    const violations = [];
    async function evaluate(name, catalog) {
        const results = await evaluateReferenceCatalog(catalog, { analyzeCost });
        const url = new URL(`../fixtures/complexity-${name}-baseline.json`, import.meta.url);
        const previous = JSON.parse(await readFile(url, "utf8"));
        try {
            assertCatalogPrecision(results, previous);
        } catch (error) {
            if (error.code !== "ERR_ASSERTION") {
                throw error;
            }
            violations.push(`${name}: ${error.message}`);
        }
        return summarizeQuality(results);
    }

    const references = await evaluate("reference", complexityReferenceCatalog);
    const variants = await evaluate("variants", complexityVariantsCatalog);
    const generalization = summarizeGeneralization(complexityVariantsCatalog, references, variants);
    const extra = transfer ? { transfer: await evaluate("transfer", complexityTransferCatalog) } : {};
    const controls = await evaluateReferenceCatalog(complexityAuditControls.map(control => control.entry));
    const matrix = complexityCoverageMatrix.map(item => {
        const { termination, outcome, notation, summary } = analyzeCoverageCase(item);
        if (outcome !== item.expectedCurrentOutcome ||
            (item.expectedNotation != null && !notation.includes(item.expectedNotation)) ||
            (outcome !== "semantic-error" && item.expectedCurrentCodes.some(code => !summary.unknownCodes.includes(code)))) {
            violations.push("Matriz: " + item.id + " no reproduce el resultado, la notación o los códigos esperados.");
        }
        return { id: item.id, termination, outcome };
    });
    const audit = summarizeQuality(controls);
    for (const row of audit.cases) {
        if (row.status !== "theta") violations.push("Control: " + row.id + "/" + row.scenario + " sin Θ.");
    }
    return {
        version: 1,
        references, variants, generalization, ...extra,
        characterization: { termination: summarizeTermination(matrix), cases: matrix },
        controls: audit.cases,
        violations,
        performance: {
            node: process.version, platform: process.platform, arch: process.arch,
            ...summarizePerformance(samples)
        }
    };
}
