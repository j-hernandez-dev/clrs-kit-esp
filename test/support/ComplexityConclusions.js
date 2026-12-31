import { describeScenarioBounds, formatScenarioBoundsInline } from "../../src/complex/report/ScenarioBounds.js";
import { withLibraries } from "./LibraryPrograms.js";
import { withoutInternalMark } from "../../src/complex/algebra/InternalNameMark.js";
import { analyzeCosts } from "./ProgramCosts.js";

/**
 * Lo que el usuario ve de cada función: `{ F: { text: "Θ(1) │ Θ(n)", bounds } }`.
 *
 * @param {string|string[]} source
 */
export function analyzeSource(source) {
    const report = analyzeCosts(withLibraries(Array.isArray(source) ? source.join("\n") : source));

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
