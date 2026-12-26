import {
    boundKindLabel,
    boundOriginLabel,
    confidenceLabel,
    countCalls,
    proofEvidence,
    proofStatusLabel,
    recurrenceLabel,
    SCENARIO_LABELS,
    statusLabel,
    traceNotes,
    traceResultLabel
} from "../ReportLabels.js";
import { PdfComposer } from "../../pdf/PdfComposer.js";
import { backdrop, baseline, beside, gap, indent, keepEnds, stack, textRows } from "../../pdf/PdfLayout.js";
import {
    BLUE, BODY, BODY_BOLD, INK, LINE, MUTED, NOTE, PANEL, style, VIOLET, WARNING, WIDTH
} from "../../pdf/PdfStyle.js";
import { drawCells, TextFont, widthOf } from "../../pdf/TextShaper.js";
import { formulaRows } from "./FormulaRows.js";
import { growthChartRow } from "./GrowthChartDrawing.js";

const SCENARIO_COLORS = Object.freeze({ best: [22, 122, 74], worst: [190, 82, 14] });
const CODE_COLORS = Object.freeze({
    plain: INK,
    keyword: [130, 20, 160],
    function: [121, 94, 38],
    number: [9, 110, 80],
    string: [163, 21, 21],
    comment: [70, 125, 60]
});

const { REGULAR, BOLD, CODE, CODE_BOLD } = TextFont;
const SOURCE = style(CODE, 8.5);

/**
 * El informe de una función en el formato PDF de la extensión. La base común
 * está en `frontend/src/pdf/`.
 *
 * @param {{
 *   report: object, item: object, source: object|null, product: { name: string, version: string },
 *   icon: object, fonts: Map<string, import("../../pdf/TrueTypeFont.js").TrueTypeFont>,
 *   measureFormula: (latex: string) => object[]|null,
 *   rasterize?: (character: string, style: object) => object|null, created?: Date
 * }} input
 * @returns {Promise<Uint8Array>}
 */
export async function createReportPdf(input) {
    return new ReportComposer(input).create();
}

class ReportComposer extends PdfComposer {

    constructor({ report, item, source, measureFormula, ...options }) {
        const fileName = item.file ?? report.document.fileName;

        super({ ...options, documentType: "Informe de complejidad algorítmica", context: [fileName, item.signature] });
        Object.assign(this, { report, item, source, measureFormula, fileName });
    }

    create() {
        const { item } = this;

        return this.save([
            ...this.title(),
            ...this.heading("Notación asintótica"),
            this.scenarioCards(),
            ...this.heading("Código de la función", this.lineRange()),
            ...this.code(),
            ...this.scenario(item.best),
            ...this.scenario(item.worst),
            ...this.assumptions(),
            ...this.callGraph()
        ], {
            title: `Informe de complejidad: ${item.signature}`,
            subject: `Archivo ${this.fileName}`
        });
    }

    title() {
        const { item } = this;

        return this.cover({
            eyebrow: "ANÁLISIS DE FUNCIÓN",
            title: item.signature,
            summary: "Comparación separada del mejor y peor caso.",
            facts: [
                ["Archivo", this.fileName],
                item.file ? ["Programa", this.report.document.fileName] : ["Función", item.name],
                ["Líneas", this.lineRange("") || "No disponibles"],
                ["Estado general", statusLabel(item.status)],
                ...this.productFacts()
            ]
        });
    }

    /** Un recuadro por escenario: orden, alcance del resultado y gráfica. */
    scenarioCards() {
        const distance = 14;
        const width = (WIDTH - distance) / 2;
        const inner = width - 24;
        const chartHeight = 128;
        const scenarios = [this.item.best, this.item.worst];
        const formulas = scenarios.map(scenario =>
            stack(this.formula(latexOf(scenario), notationOf(scenario), { size: 17, width: inner })));
        const formulaHeight = Math.max(...formulas.map(formula => formula.height));
        const cards = scenarios.map((scenario, index) => {
            const color = SCENARIO_COLORS[scenario.name];
            const notation = notationOf(scenario);

            return {
                color,
                content: stack([
                    this.labels(
                        SCENARIO_LABELS[scenario.name].toUpperCase(), style(BOLD, 7.5, color),
                        scenario.conclusion?.label ?? "No determinado", style(BOLD, 7.5, MUTED), inner
                    ),
                    gap(4),
                    formulas[index],
                    gap(4 + formulaHeight - formulas[index].height),
                    ...this.text(
                        scenario.conclusion?.summary ?? "Consulta el desarrollo para conocer el alcance del resultado.",
                        NOTE, { width: inner }
                    )
                ]),
                chart: stack([
                    this.labels("Crecimiento asintótico", style(BOLD, 8), notation, style(REGULAR, 8, MUTED), inner),
                    gap(4),
                    growthChartRow(this.shaper, orderOf(scenario), { width: inner, height: chartHeight })
                ])
            };
        });
        const contentHeight = Math.max(...cards.map(card => card.content.height));
        const height = 14 + contentHeight + 12 + cards[0].chart.height + 10;

        return {
            height,
            draw(page, x, y) {
                cards.forEach((card, index) => {
                    const left = x + index * (width + distance);
                    page.rectangle({ x: left, y, width, height, radius: 5, stroke: LINE });
                    page.rectangle({ x: left + 12, y: y - 0.75, width: 36, height: 2.5, fill: card.color });
                    card.content.draw(page, left + 12, y + 12);
                    card.chart.draw(page, left + 12, y + 14 + contentHeight + 12);
                });
            }
        };
    }

    code() {
        if (this.source == null) {
            return this.text("El código de la función no está disponible.", NOTE);
        }

        const { startLine, lines } = this.source;
        const digits = String(startLine + lines.length - 1).length;
        const gutter = 16 + this.shaper.measure("0".repeat(digits), SOURCE);
        const rows = lines.flatMap((spans, index) => {
            // La continuación de una línea larga se sangra más que su comienzo.
            const margin = spans[0]?.text.match(/^\s*/u)[0].replaceAll("\t", "    ").length ?? 0;
            const text = textRows(this.shaper, spans.map(span => ({
                text: span.text, style: { ...SOURCE, color: CODE_COLORS[span.kind] ?? INK }
            })), SOURCE, WIDTH - gutter - 18, {
                leading: 1.35, hang: this.shaper.measure(" ".repeat(Math.min(margin, 32) + 4), SOURCE)
            });
            const number = textRows(this.shaper, String(startLine + index), { ...SOURCE, color: MUTED }, gutter - 8, {
                leading: 1.35, align: "right"
            });

            return beside(number, text, gutter + 6);
        });

        return backdrop([gap(6, { keep: true }), ...keepEnds(rows), gap(6)], (page, x, y, height) => {
            // Un poco más alto que la fila: así no se ven cortes entre fondos.
            page.rectangle({ x: x + 2, y, width: WIDTH - 2, height: height + 0.3, fill: PANEL });
            page.rectangle({ x, y, width: 2, height: height + 0.3, fill: BLUE });
        });
    }

    scenario(scenario) {
        return [
            ...this.heading(SCENARIO_LABELS[scenario.name], notationOf(scenario), SCENARIO_COLORS[scenario.name]),
            ...this.bounds(scenario.bounds),
            ...this.proof(scenario),
            ...this.list("Condiciones asintóticas", scenario.asymptotic.conditions),
            ...this.recurrence(scenario.recurrence),
            ...this.steps(scenario.explanations),
            ...this.trace(scenario.interprocedural),
            ...this.reasons(scenario.reasons)
        ];
    }

    bounds(bounds) {
        if (bounds == null) { return []; }

        const side = (label, value) => value == null ? [] : [
            { text: `${label} ` },
            { text: readable(value.notation), style: BODY_BOLD },
            { text: ` ${boundOriginLabel(value)}` }
        ];
        const range = bounds.range == null ? [] : [
            ...side("al menos", bounds.lower),
            ...(bounds.lower != null && bounds.upper != null ? [{ text: "; " }] : []),
            ...side("a lo más", bounds.upper)
        ];

        return this.facts([
            range.length > 0 && ["Mejor cota disponible", range],
            bounds.witness != null && ["Entrada testigo", bounds.witness.label],
            bounds.measure != null && [`${bounds.measureName} en la recursión`, [{ text: bounds.measure, style: style(CODE, 9) }]],
            bounds.rule != null && ["Regla", bounds.rule.label]
        ]);
    }

    proof(scenario) {
        const proof = scenario.conclusion?.proof;
        if (proof == null) { return []; }

        return [
            ...this.subheading("Verificación del resultado", proofStatusLabel(proof.status)),
            ...this.facts([
                ["Confianza", confidenceLabel(proof.confidence)],
                ["Alcance", boundKindLabel(proof.boundKind)]
            ]),
            gap(1),
            ...this.bullets(proofEvidence(scenario))
        ];
    }

    recurrence(recurrence) {
        if (recurrence == null) { return []; }

        return [
            ...this.subheading("Resolución de la recurrencia", recurrenceLabel(recurrence)),
            ...this.facts([["Método", recurrence.methodLabel ?? "no especificado"]]),
            gap(1),
            ...this.bullets(recurrence.evidence)
        ];
    }

    steps(steps) {
        const left = 22;
        const padding = 10;

        return [
            ...this.subheading("Desarrollo de la simplificación", `${steps.length} pasos`),
            ...steps.flatMap((step, index) => {
                const number = this.shaper.shape(String(index + 1), style(BOLD, 8, [255, 255, 255]));
                const [title, ...rest] = this.text(step.title, BODY_BOLD, { width: WIDTH - left, keep: true });
                const formula = this.formula(step.formula.latex, step.formula.text, {
                    size: 12, width: WIDTH - left - 2 * padding
                });

                return [
                    {
                        ...title,
                        draw(page, x, y) {
                            page.rectangle({ x, y: y + title.height / 2 - 7, width: 14, height: 14, radius: 7, fill: BLUE });
                            drawCells(page, number, x + 7 - widthOf(number) / 2, y + baseline(8, title.height));
                            title.draw(page, x + left, y);
                        }
                    },
                    ...indent(rest, left),
                    gap(3, { keep: true }),
                    ...backdrop(
                        [gap(4, { keep: true }), ...keepEnds(indent(formula, left + padding)), gap(4, { keep: true })],
                        (page, x, y, height) =>
                            page.rectangle({ x: x + left, y, width: WIDTH - left, height: height + 0.3, fill: PANEL })
                    ),
                    gap(3, { keep: true }),
                    ...indent(this.text(step.explanation, NOTE, { width: WIDTH - left }), left),
                    gap(7)
                ];
            })
        ];
    }

    trace(trace) {
        if (trace == null) { return []; }

        const calls = countCalls(trace.traces);
        return [
            ...this.subheading(trace.title, `${calls} ${calls === 1 ? "llamada" : "llamadas"}`),
            ...this.text(trace.summary, NOTE),
            gap(4),
            ...trace.traces.flatMap(step => this.traceStep(step, 0))
        ];
    }

    traceStep(step, depth) {
        // Una cadena muy profunda deja de sangrarse para conservar su ancho.
        const left = Math.min(depth, 10) * 14 + 8;
        const width = WIDTH - left;
        const resolved = step.result.status === "resolved";
        const resultWidth = width * 0.4;
        const code = style(CODE, 8.5);
        // Cada pareja se mantiene unida al repartirlas en líneas.
        const together = text => text.replaceAll(" ", "\u00A0");
        const bindings = step.bindings.map(binding => together(`${binding.parameter} = ${binding.argument.text}`));
        const replacements = (step.transfer?.replacements ?? []).flatMap((item, index) => [
            { text: together(`${index > 0 ? "    " : ""}${item.variable} `) },
            { text: "⇒", style: style(REGULAR, 9, MUTED) },
            { text: together(` ${readable(item.notation)}`) }
        ]);
        const rows = [
            ...beside(
                this.text([
                    {
                        text: step.caller?.name == null ? "Función analizada  " : `${step.caller.name} llama a  `,
                        style: NOTE
                    },
                    { text: step.functionName, style: style(CODE_BOLD, 9.5) }
                ], BODY, { width: width - resultWidth - 10, keep: bindings.length + replacements.length > 0 }),
                this.text(readable(traceResultLabel(step.result)), style(BOLD, 9.5, resolved ? BLUE : WARNING), {
                    width: resultWidth, align: "right"
                }),
                width - resultWidth
            ),
            ...(bindings.length > 0 ? this.text(bindings.join("    "), code, { width, keep: replacements.length > 0 }) : []),
            ...(replacements.length > 0 ? this.text(replacements, code, { width }) : []),
            ...traceNotes(step).flatMap(note =>
                this.text(note.text, { ...NOTE, color: note.kind === "warning" ? WARNING : MUTED }, { width }))
        ];

        return [
            ...backdrop(indent(rows, left), (page, x, y, height) =>
                page.rectangle({ x: x + left - 8, y, width: 1.5, height: height + 0.3, fill: depth === 0 ? BLUE : VIOLET })),
            gap(5),
            ...step.children.flatMap(child => this.traceStep(child, depth + 1))
        ];
    }

    reasons(reasons) {
        if (reasons.length === 0) { return []; }

        return [
            ...this.subheading("Información pendiente", String(reasons.length)),
            ...this.bullets(reasons.map(reason => [
                { text: reason.code, style: style(CODE_BOLD, 8.5) },
                { text: `  ${reason.message}` },
                ...(reason.location?.startLine > 0
                    ? [{ text: ` (línea ${reason.location.startLine})`, style: { ...BODY, color: MUTED } }]
                    : [])
            ]))
        ];
    }

    assumptions() {
        const { assumptions, evidence } = this.item;
        if (assumptions.length + evidence.length === 0) { return []; }

        return [
            ...this.heading("Supuestos y evidencia"),
            ...this.list("Supuestos", assumptions),
            ...this.list("Evidencia", evidence)
        ];
    }

    callGraph() {
        const graph = this.item.callGraph;
        if (graph == null || graph.edges.length === 0) { return []; }

        const nodes = new Map(graph.nodes.map(node => [node.id, node]));
        // Varias llamadas entre las mismas funciones ocupan una sola línea.
        const calls = Map.groupBy(graph.edges, edge => `${edge.from}\n${edge.to}`);
        const name = id => {
            const node = nodes.get(id);
            return { text: node?.label ?? id, style: style(node?.current ? CODE_BOLD : CODE, 9, node?.current ? BLUE : INK) };
        };

        return [
            ...this.heading("Grafo de llamadas", "Relaciones directas"),
            ...[...calls.values()].flatMap(([edge, ...others]) => this.text([
                name(edge.from), { text: "  →  ", style: style(REGULAR, 10, MUTED) }, name(edge.to),
                { text: others.length > 0 ? `   (${others.length + 1} llamadas)` : "", style: NOTE }
            ], BODY, { leading: 1.6 }))
        ];
    }

    /** Una fórmula que no se puede medir o no cabe se escribe como texto. */
    formula(latex, text, { size, width }) {
        return formulaRows(this.measureFormula(latex), { text, size, width, color: INK, fonts: this.fonts }) ??
            this.text(text, style(CODE, Math.min(size, 9)), { width });
    }

    lineRange(prefix = "línea") {
        if (this.source == null) { return ""; }

        const { startLine, lines } = this.source;
        const endLine = startLine + lines.length - 1;
        const range = startLine === endLine ? String(startLine) : `${startLine} a ${endLine}`;
        return prefix === "" ? range : `${prefix}${startLine === endLine ? "" : "s"} ${range}`;
    }
}

function orderOf(scenario) {
    return scenario.conclusion?.notation ?? scenario.asymptotic.notation;
}

function notationOf(scenario) {
    return readable(orderOf(scenario));
}

/** «n^2» se escribe «n²»; un exponente compuesto se queda como está. */
function readable(notation) {
    return notation.replace(/\^(\d+|[nk])(?![\w(])/gu, (_, exponent) =>
        Array.from(exponent, digit => "⁰¹²³⁴⁵⁶⁷⁸⁹ⁿᵏ"["0123456789nk".indexOf(digit)]).join(""));
}

function latexOf(scenario) {
    return scenario.conclusion?.latex ?? scenario.asymptotic.latex;
}
