import { costExpressionKey, sharingExpressions } from "../algebra/CostExpression.js";
import { formatCostExpression } from "../algebra/CostExpressionFormatter.js";
import { costNameOf, functionOfCost } from "../algebra/CostName.js";
import { stripInternalMarks } from "../algebra/InternalNameMark.js";
import { readableNames } from "../algebra/ReadableNames.js";
import { describeCallGraph } from "./CallGraphReport.js";
import { describeCallTrace } from "./CallTraceReport.js";
import { formatCostExpressionLatex } from "./CostExpressionLatexFormatter.js";
import { nameNotes } from "./NameNotes.js";
import { orderGrowth } from "./OrderGrowth.js";
import { orderLatex } from "./OrderLatex.js";
import { pendingReasons } from "./PendingReasons.js";
import { describeScenarioBounds, describeStructuralSizes, ruleLabel } from "./ScenarioBounds.js";

const ComplexityReportStatus = Object.freeze({
    KNOWN: "known",
    CONDITIONAL: "conditional",
    PARTIAL: "partial",
    UNKNOWN: "unknown"
});
const STATUS_OF_ANALYSIS = Object.freeze({
    determined: ComplexityReportStatus.KNOWN,
    conditional: ComplexityReportStatus.CONDITIONAL
});

/**
 * Convierte el informe rico del analizador en datos serializables y estables
 * para una versión concreta del documento. No vuelve a analizar el AST.
 */
export class ComplexityReportBuilder {

    /**
     * @param {any} costReport
     * @param {{
     *   uri?: string|null,
     *   fileName?: string,
     *   version?: number|null,
     *   rootSourceId?: string|null,
     *   sourceName?: (sourceId: string) => string
     * }} [document]
     * `rootSourceId` y `sourceName` nombran el archivo de las funciones que
     * vienen de un archivo incluido.
     */
    build(costReport, document = {}) {
        if (!Array.isArray(costReport?.statementsCost)) {
            throw new TypeError("ComplexityReportBuilder requires a cost report.");
        }

        const functions = sharingExpressions(() => costReport.statementsCost
            .filter(node => node.type === "FunctionDeclaration")
            .map(node => ({
                ...describeFunction(node, costReport),
                file: includedFile(node.location, document)
            })));

        return Object.freeze({
            kind: "complexity-report",
            document: Object.freeze({
                uri: document.uri ?? null,
                fileName: document.fileName ?? "Documento CLRS",
                version: document.version ?? null
            }),
            status: combineStatuses(functions.map(item => item.status)),
            generatedAt: new Date().toISOString(),
            // Una función del usuario que oculta otra de la biblioteca se
            // muestra con el nombre que escribió, sin la marca interna.
            functions: stripInternalMarks(functions)
        });
    }
}

export const complexityReportBuilder = new ComplexityReportBuilder();

function describeFunction(node, report) {
    const summary = node.functionCostSummary;
    const vertex = report.functionCallGraph?.getVertex(node) ?? null;
    const name = vertex?.sourceName ?? functionOfCost(summary?.name ?? "FUNCIÓN");
    const parameters = [...(summary?.parameters ?? [])];
    const cost = node.scenarioCost;
    const analysis = node.scenarioAsymptoticAnalysis;
    // Misma fuente que el costo en línea de la cabecera.
    const bounds = describeScenarioBounds(node);
    const scenario = (scenarioName, details) => describeScenario({
        bound: bounds[scenarioName],
        reasons: pendingReasons(
            report.unknownComplexityAnalysis, node, bounds[scenarioName].order == null ? [scenarioName] : []
        ),
        trace: describeCallTrace(report.interproceduralProvenance, summary?.name, scenarioName),
        ...details
    });
    const best = scenario("best", {
        original: node.bestScenarioCost?.expression ?? cost?.best ?? node.costExpression,
        simplified: node.bestScenarioCost?.simplified ?? cost?.simplifiedBest ?? node.simplifiedCostExpression,
        recurrence: node.bestRecurrenceAnalysis ?? null
    });
    const worst = scenario("worst", {
        original: cost?.worst ?? node.costExpression,
        simplified: cost?.simplifiedWorst ?? node.simplifiedCostExpression,
        recurrence: node.recurrenceAnalysis ?? null
    });

    return {
        id: summary?.name ?? name,
        name,
        costName: summary?.name ?? costNameOf(name),
        parameters,
        signature: `${name}(${parameters.join(", ")})`,
        location: node.location ?? null,
        status: combineStatuses([best.status, worst.status]),
        best,
        worst,
        assumptions: distinct([
            ...(cost?.assumptions ?? []), ...(analysis.best?.assumptions ?? []), ...(analysis.worst?.assumptions ?? [])
        ]),
        evidence: distinct([
            ...describeStructuralSizes(node), ...(cost?.evidence ?? []), ...(analysis.evidence ?? [])
        ]),
        callGraph: describeCallGraph(report.functionCallGraph, vertex)
    };
}

function describeScenario({ bound, original, simplified, reasons, recurrence, trace }) {
    const { analysis, presented } = bound;
    const names = readableNames(original, simplified);
    const originalFormula = formula(original, names);
    const isSimpler = original !== simplified && costExpressionKey(original) !== costExpressionKey(simplified);
    const simplifiedFormula = isSimpler ? formula(simplified, names) : originalFormula;
    const status = STATUS_OF_ANALYSIS[analysis?.status] ?? ComplexityReportStatus.UNKNOWN;
    const recurrenceSummary = describeRecurrence(recurrence);
    const conditions = distinct(analysis?.assumptions ?? []);
    const latex = orderLatex(bound.order, bound.operator);

    return {
        name: bound.name,
        status,
        confidence: bound.confidence,
        bounds: serializeBounds(bound),
        recurrence: recurrenceSummary,
        original: originalFormula,
        simplified: simplifiedFormula,
        asymptotic: {
            status,
            notation: analysis?.notation ?? "O(?)",
            code: bound.code,
            message: bound.message,
            conditions
        },
        conclusion: {
            ...presented,
            latex,
            growth: orderGrowth(bound.order),
            proof: {
                status: presented.proofStatus,
                verified: presented.verified,
                confidence: bound.confidence,
                boundKind: presented.boundKind ?? "unknown",
                evidence: distinct([...(analysis?.evidence ?? []), ...(recurrenceSummary?.evidence ?? [])])
            }
        },
        explanations: [
            {
                stage: "model",
                title: "Función de costo",
                formula: originalFormula,
                explanation: [
                    "El analizador suma los costos constantes, llamadas y cantidades de iteraciones de los caminos de este escenario.",
                    ...nameNotes(names)
                ].join(" ")
            },
            {
                stage: "algebra",
                title: "Simplificación algebraica",
                formula: simplifiedFormula,
                explanation: isSimpler
                    ? "Se aplanaron sumas y productos, se eliminaron elementos neutros y se combinaron términos equivalentes mediante identidades algebraicas seguras."
                    : "La expresión ya se encontraba en la forma algebraica más simple que el analizador puede justificar con seguridad."
            },
            {
                stage: "asymptotic",
                title: "Conclusión asintótica",
                formula: { text: presented.notation, latex },
                explanation: presented.summary
            }
        ],
        interprocedural: trace,
        reasons: reasons.map(({ code, message, category, location }) => ({
            code, message, category, location: location ?? null
        }))
    };
}

/** Mejor cota verdadera disponible, entrada testigo y regla del escenario. */
function serializeBounds({ lower, upper, range, witness, rule, measure, measureName }) {
    const side = value => value == null ? null : {
        notation: value.notation,
        latex: orderLatex(value.order, value.operator),
        from: value.from,
        conditions: value.conditions
    };

    return { lower: side(lower), upper: side(upper), range, witness, rule, measure, measureName };
}

function describeRecurrence(analysis) {
    if (analysis == null) {
        return null;
    }

    return {
        status: analysis.status,
        method: analysis.method,
        methodLabel: analysis.method == null ? null : ruleLabel(`recurrence:${analysis.method}`),
        boundKind: analysis.boundKind ?? "tight",
        tight: analysis.tight ?? analysis.boundKind !== "upper",
        evidence: distinct(analysis.evidence ?? [])
    };
}

function formula(expression, names) {
    return {
        text: formatCostExpression(expression, names),
        latex: formatCostExpressionLatex(expression, names)
    };
}

function combineStatuses(statuses) {
    const { KNOWN, CONDITIONAL, PARTIAL, UNKNOWN } = ComplexityReportStatus;

    if (statuses.every(status => status === UNKNOWN)) {
        return UNKNOWN;
    }

    if (statuses.includes(UNKNOWN) || statuses.includes(PARTIAL)) {
        return PARTIAL;
    }

    return statuses.includes(CONDITIONAL) ? CONDITIONAL : KNOWN;
}

/**
 * Nombre del archivo incluido donde está la función, o null si está en el
 * documento del informe.
 */
function includedFile(location, { rootSourceId = null, sourceName }) {
    const sourceId = location?.sourceId ?? null;

    return sourceId == null || rootSourceId == null || sourceId === rootSourceId
        ? null
        : sourceName?.(sourceId) ?? sourceId;
}

function distinct(values) {
    return [...new Set(values.map(String))];
}
