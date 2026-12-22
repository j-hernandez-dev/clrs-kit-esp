import { CostAnalysisVisitor } from "../../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../../src/complex/coverage/index.js";
import { TerminationAnalysisStatus as Status } from "../../src/complex/iteration/TerminationAnalysis.js";
import { parseSource } from "../../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../../src/semantic/SemanticAnalyzer.js";
import { withLibraries } from "./LibraryPrograms.js";

// La matriz incluye casos inválidos deliberados. Una excepción inesperada
// en el resto del banco no se convierte en un resultado desconocido.
export function analyzeCoverageCase(item, { analyzeCost } = {}) {
    const source = withLibraries(Array.isArray(item.source) ? item.source.join("\n") : item.source);
    const { ast } = parseSource(source);
    try {
        new SemanticAnalyzer().analyze(ast);
    } catch (semanticError) {
        if (item.expectedCurrentOutcome !== "semantic-error") {
            throw semanticError;
        }
        const summary = summarizeComplexityCoverage({ semanticError });
        return { report: null, summary, outcome: summary.outcome, notation: [], termination: "excluded" };
    }

    const report = analyzeCost ? analyzeCost(ast, item.id) : new CostAnalysisVisitor().costAnalysis(ast);
    const summary = summarizeComplexityCoverage({
        report,
        functionName: item.functionName ?? null,
        scenario: item.scenario ?? "worst"
    });
    return {
        report, summary, outcome: summary.outcome, notation: summary.notation,
        termination: localTermination(report, summary)
    };
}

// Una observación por función objetivo, no una por escenario ni por vuelta.
// Los estados de ciclo ya están agregados por la cobertura. La recurrencia
// tiene su propia evidencia (también en componentes de recursión mutua).
function localTermination(report, summary) {
    const node = report.statementsCost.find(item =>
        report.functionCallGraph?.getVertex(item)?.sourceName === summary.functionName
    );
    if (!node) {
        return Status.UNKNOWN;
    }
    const statuses = [...summary.termination];
    const profile = node.recurrenceScenarioProfile;
    if (profile?.applicable || node.functionCostSummary?.directRecursion?.worst || node.functionCallComponent?.mutual) {
        statuses.push(profile?.terminationProven ? Status.TERMINATES : Status.UNKNOWN);
    }
    if (statuses.length === 0) {
        return "not-applicable";
    }
    return [Status.NON_TERMINATING, Status.MAY_TERMINATE, Status.UNKNOWN, Status.TERMINATES]
        .find(status => statuses.includes(status)) ?? Status.UNKNOWN;
}
