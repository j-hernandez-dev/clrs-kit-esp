import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { describeScenarioBounds, formatScenarioBoundsInline } from "../../src/complex/report/ScenarioBounds.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { withLibraries } from "./LibraryPrograms.js";
import { withoutInternalMark } from "../../src/complex/algebra/InternalNameMark.js";

/**
 * Lo que el usuario ve de cada función: `{ F: { text: "Θ(1) │ Θ(n)", bounds } }`.
 *
 * @param {string|string[]} source
 */
export function analyzeSource(source) {
    const { ast } = parseSource(withLibraries(Array.isArray(source) ? source.join("\n") : source));

    const semanticModel = new SemanticAnalyzer().analyze(ast);
    const report = new CostAnalysisVisitor().costAnalysis(ast, { semanticModel });

    return Object.fromEntries(report.statementsCost
        .map(node => [report.functionCallGraph?.getVertex(node)?.sourceName, node])
        .filter(([name]) => name != null)
        .map(([name, node]) => {
            const bounds = describeScenarioBounds(node);

            return [withoutInternalMark(name), { node, bounds, text: formatScenarioBoundsInline(bounds) }];
        }));
}

/** Una conclusión sin los códigos: `?` es «no determinado». */
export function withoutCodes(text) {
    return text
        .replace(/\? [A-Z_]+/gu, "?")
        .replace(/^\? │ \?$/u, "?");
}
