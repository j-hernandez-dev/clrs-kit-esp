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
import { formulaRows } from "./FormulaRows.js";
import { growthChartRow } from "./GrowthChartDrawing.js";
import { PdfDocument } from "./PdfDocument.js";
import { backdrop, baseline, beside, gap, indent, keepEnds, paginate, stack, textRows } from "./PdfLayout.js";
import { drawCells, TextFont, TextShaper, truncate, widthOf } from "./TextShaper.js";

/** A4, en puntos. */
const PAGE = Object.freeze({ width: 595.28, height: 841.89 });
const MARGIN = 48;
const FRAME = Object.freeze({ left: MARGIN, top: 86, bottom: PAGE.height - 56 });
const WIDTH = PAGE.width - 2 * MARGIN;

const INK = [28, 32, 45];
const MUTED = [98, 104, 120];
const LINE = [222, 226, 236];
const PANEL = [246, 247, 251];
// Los dos colores del icono de la extensión.
const BLUE = [37, 84, 235];
const VIOLET = [104, 40, 214];
const WARNING = [176, 74, 10];
const SCENARIO_COLORS = Object.freeze({ best: [22, 122, 74], worst: [190, 82, 14] });
const CODE_COLORS = Object.freeze({
    plain: INK,
    keyword: [130, 20, 160],
    function: [121, 94, 38],
    number: [9, 110, 80],
    string: [163, 21, 21],
    comment: [70, 125, 60]
});

const style = (font, size, color = INK) => ({ font, size, color });
const { REGULAR, BOLD, CODE, CODE_BOLD } = TextFont;
const BODY = style(REGULAR, 9.5);
const BODY_BOLD = style(BOLD, 9.5);
const NOTE = style(REGULAR, 8.5, MUTED);
const SOURCE = style(CODE, 8.5);

/**
 * El informe de una función en el formato PDF de la extensión.
 *
 * @param {{
 *   report: object, item: object, source: object|null, product: { name: string, version: string },
 *   icon: object, fonts: Map<string, import("./TrueTypeFont.js").TrueTypeFont>,
 *   measureFormula: (latex: string) => object[]|null,
 *   rasterize?: (character: string, style: object) => object|null, created?: Date
 * }} input
 * @returns {Promise<Uint8Array>}
 */
export async function createReportPdf(input) {
    const { report, item, product, created = new Date() } = input;
    const document = new PdfDocument({
        ...PAGE,
        title: `Informe de complejidad: ${item.signature}`,
        subject: `Archivo ${item.file ?? report.document.fileName}`,
        creator: `${product.name} ${product.version}`,
        created
    });
    const composer = new ReportComposer({ ...input, created });

    paginate(document, composer.compose(), FRAME);
    document.pages.forEach((page, index) => {
        composer.drawHeader(page);
        composer.drawFooter(page, index + 1, document.pages.length);
    });

    return document.save();
}

class ReportComposer {
    #sections = 0;

    constructor({ report, item, source, product, icon, fonts, measureFormula, rasterize, created }) {
        Object.assign(this, { report, item, source, product, icon, fonts, measureFormula, created });
        this.fileName = item.file ?? report.document.fileName;
        this.shaper = new TextShaper({
            symbols: ["Main-Regular", "AMS-Regular", "Math-Italic"].map(name => fonts.get(name)),
            rasterize
        });
    }

    compose() {
        const { item } = this;

        return [
            ...this.title(),
            ...this.heading("Notación asintótica"),
            this.scenarioCards(),
            ...this.heading("Código de la función", this.lineRange()),
            ...this.code(),
            ...this.scenario(item.best),
            ...this.scenario(item.worst),
            ...this.context(),
            ...this.callGraph()
        ];
    }

    title() {
        const { item, product } = this;
        const entries = [
            ["Archivo", this.fileName],
            item.file ? ["Programa", this.report.document.fileName] : ["Función", item.name],
            ["Líneas", this.lineRange("") || "No disponibles"],
            ["Estado general", statusLabel(item.status)],
            ["Fecha", new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(this.created)],
            ["Extensión", `${product.name} ${product.version}`]
        ];

        return [
            ...this.text("ANÁLISIS DE FUNCIÓN", style(BOLD, 7.5, BLUE), { keep: true }),
            ...this.text(item.signature, style(BOLD, 20), { leading: 1.25, keep: true }),
            ...this.text("Comparación separada del mejor y peor caso.", NOTE, { keep: true }),
            gap(10, { keep: true }),
            this.dataGrid(entries, 3)
        ];
    }

    /** Datos del informe en un recuadro, por columnas. */
    dataGrid(entries, columns) {
        const column = WIDTH / columns;
        const cells = entries.map(([label, value]) => stack([
            ...this.text(label, style(REGULAR, 7.5, MUTED), { width: column - 20 }),
            ...this.text(value, style(BOLD, 9), { width: column - 20 })
        ]));
        const heights = [];
        cells.forEach((cell, index) => {
            const line = Math.floor(index / columns);
            heights[line] = Math.max(heights[line] ?? 0, cell.height);
        });
        const padding = 9;

        return {
            height: heights.reduce((total, height) => total + height + padding, padding),
            draw(page, x, y) {
                page.rectangle({ x, y, width: WIDTH, height: this.height, radius: 5, fill: PANEL, stroke: LINE });
                let top = y + padding;
                heights.forEach((height, line) => {
                    cells.slice(line * columns, (line + 1) * columns).forEach((cell, index) =>
                        cell.draw(page, x + 10 + index * column, top));
                    top += height + padding;
                });
            }
        };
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
            bounds.measure != null && ["n en la recursión", [{ text: bounds.measure, style: style(CODE, 9) }]],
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

    context() {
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

    drawHeader(page) {
        const top = 28;
        const text = MARGIN + 40;
        const right = PAGE.width - MARGIN;
        const available = 210;
        const place = (value, valueStyle, y) => {
            const cells = truncate(
                this.shaper.shape(value, valueStyle), available, this.shaper.shape("…", valueStyle)
            );
            drawCells(page, cells, right - widthOf(cells), y);
        };

        page.image(this.icon, { x: MARGIN, y: top, width: 31, height: 31 });
        drawCells(page, this.shaper.shape(this.product.name, style(BOLD, 12.5)), text, top + 13);
        drawCells(page, this.shaper.shape("Informe de complejidad algorítmica", NOTE), text, top + 26);
        place(this.fileName, style(BOLD, 8.5), top + 13);
        place(this.item.signature, NOTE, top + 26);

        // Del azul al violeta del icono, por tramos.
        const segments = 32;
        for (let index = 0; index < segments; index += 1) {
            const ratio = index / (segments - 1);
            page.rectangle({
                x: MARGIN + WIDTH * index / segments,
                y: top + 39,
                width: WIDTH / segments + (index < segments - 1 ? 0.3 : 0),
                height: 1.6,
                fill: BLUE.map((channel, position) => channel + (VIOLET[position] - channel) * ratio)
            });
        }
    }

    drawFooter(page, number, count) {
        const y = PAGE.height - 28;
        const total = this.shaper.shape(`Página ${number} de ${count}`, style(REGULAR, 8, MUTED));

        page.line(MARGIN, y - 13, PAGE.width - MARGIN, y - 13, { color: LINE, lineWidth: 0.75 });
        drawCells(page, this.shaper.shape(
            `Generado con ${this.product.name} ${this.product.version}`, style(REGULAR, 8, MUTED)
        ), MARGIN, y);
        drawCells(page, total, PAGE.width - MARGIN - widthOf(total), y);
    }

    /** Título de apartado, numerado. La nota va a la derecha. */
    heading(title, note = "", color = BLUE) {
        this.#sections += 1;
        const label = this.labels(`${this.#sections}. ${title}`, style(BOLD, 13), note, style(REGULAR, 9, MUTED), WIDTH, 20);

        return [
            gap(18, { keep: true }),
            {
                height: 24,
                keep: true,
                draw(page, x, y) {
                    label.draw(page, x, y);
                    page.line(x, y + 22, x + WIDTH, y + 22, { color: LINE, lineWidth: 0.75 });
                    page.rectangle({ x, y: y + 21.2, width: 30, height: 1.6, fill: color });
                }
            },
            gap(8, { keep: true })
        ];
    }

    subheading(title, note = "") {
        return [
            gap(9, { keep: true }),
            { ...this.labels(title, style(BOLD, 10.5), note, NOTE, WIDTH, 16), keep: true },
            gap(3, { keep: true })
        ];
    }

    /** Dos textos de una línea: uno a la izquierda y otro a la derecha. */
    labels(left, leftStyle, right, rightStyle, width, height = leftStyle.size * 1.5) {
        const { shaper } = this;
        const end = truncate(shaper.shape(right, rightStyle), width * 0.6, shaper.shape("…", rightStyle));
        const start = truncate(shaper.shape(left, leftStyle), width - widthOf(end) - 10, shaper.shape("…", leftStyle));

        return {
            height,
            draw(page, x, y) {
                const line = y + baseline(leftStyle.size, height);
                drawCells(page, start, x, line);
                drawCells(page, end, x + width - widthOf(end), line);
            }
        };
    }

    facts(entries) {
        const label = 130;

        // Son pocos y cortos: no se separan entre páginas.
        return entries.filter(Boolean).flatMap(([name, value], index, shown) => [
            ...beside(
                this.text(name, { ...BODY, color: MUTED }, { width: label - 10, keep: index < shown.length - 1 }),
                this.text(value, BODY, { width: WIDTH - label, keep: index < shown.length - 1 }),
                label
            ),
            gap(2, { keep: index < shown.length - 1 })
        ]);
    }

    list(title, values) {
        return values.length === 0 ? [] : [...this.subheading(title), ...this.bullets(values)];
    }

    bullets(values) {
        const left = 12;

        return values.flatMap(value => [
            ...beside(
                this.text("•", { ...BODY, color: BLUE }, { width: left }),
                this.text(value, BODY, { width: WIDTH - left }),
                left
            ),
            gap(2.5)
        ]);
    }

    /** Una fórmula que no se puede medir o no cabe se escribe como texto. */
    formula(latex, text, { size, width }) {
        return formulaRows(this.measureFormula(latex), { text, size, width, color: INK, fonts: this.fonts }) ??
            this.text(text, style(CODE, Math.min(size, 9)), { width });
    }

    text(value, textStyle, { width = WIDTH, ...options } = {}) {
        return textRows(this.shaper, value, textStyle, width, options);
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
