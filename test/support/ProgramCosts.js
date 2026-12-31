import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { analyzeFiles, UnreadableProgram } from "./ProgramReader.js";

/**
 * El costo de un programa, como lo calcula la extensión.
 *
 * @param {string|Record<string, string>} program su texto o, si tiene varios archivos, el de cada uno por su ruta
 */
export function analyzeCosts(program) {
    const { ok, diagnostics, ast, linked, semanticModel } =
        analyzeFiles(typeof program === "string" ? { "/p/programa.clrs": program } : program);

    if (!ok) { throw new UnreadableProgram(diagnostics); }

    return new CostAnalysisVisitor().costAnalysis(linked?.ast ?? ast, { semanticModel });
}
