import { PdfDocument } from "./PdfDocument.js";
import { baseline, beside, gap, indent, paginate, stack, textRows } from "./PdfLayout.js";
import { BLUE, BODY, BODY_BOLD, FRAME, LINE, MARGIN, MUTED, NOTE, PAGE, PANEL, style, VIOLET, WIDTH } from "./PdfStyle.js";
import { drawCells, TextFont, TextShaper, truncate, widthOf } from "./TextShaper.js";

const { REGULAR, BOLD } = TextFont;
/** Margen interior de las celdas y grosor de sus líneas. */
const CELL = Object.freeze({ x: 8, y: 5, line: 0.6 });
/** Una fila de tabla más baja que esto no se reparte entre páginas. */
const WHOLE_ROW_HEIGHT = 200;
const SYMBOL_FONTS = Object.freeze(["Main-Regular", "AMS-Regular", "Math-Italic"]);

/**
 * Base de los PDF de la extensión: encabezado, pie, portada, apartados y las
 * piezas de texto. Cada documento la hereda y aporta sólo su contenido, como
 * una lista de filas de `PdfLayout`.
 */
export class PdfComposer {
    #sections = 0;

    /**
     * @param {{
     *   product: { name: string, version: string }, icon: object,
     *   fonts: Map<string, import("./TrueTypeFont.js").TrueTypeFont>,
     *   rasterize?: (character: string, style: object) => object|null, created?: Date,
     *   documentType: string, context: [string, string]
     * }} options
     *   `documentType` y las dos líneas de `context` van en el encabezado de cada página.
     */
    constructor({ product, icon, fonts, rasterize, created = new Date(), documentType, context }) {
        Object.assign(this, { product, icon, fonts, created, documentType, context });
        this.shaper = new TextShaper({ symbols: SYMBOL_FONTS.map(name => fonts.get(name)), rasterize });
    }

    /**
     * Escribe el documento.
     *
     * @param {object[]} rows
     * @param {{ title: string, subject: string }} metadata
     * @returns {Promise<Uint8Array>}
     */
    save(rows, { title, subject }) {
        const document = new PdfDocument({
            ...PAGE,
            title,
            subject,
            creator: `${this.product.name} ${this.product.version}`,
            created: this.created
        });

        paginate(document, rows, FRAME);
        document.pages.forEach((page, index) => {
            this.#drawHeader(page);
            this.#drawFooter(page, index + 1, document.pages.length);
        });

        return document.save();
    }

    /** Título del documento y sus datos. No ocupa una página aparte. */
    cover({ eyebrow, title, summary, facts }) {
        return [
            ...this.text(eyebrow, style(BOLD, 7.5, BLUE), { keep: true }),
            ...this.text(title, style(BOLD, 20), { leading: 1.25, keep: true }),
            ...this.text(summary, NOTE, { keep: true }),
            gap(10, { keep: true }),
            this.dataGrid(facts, 3)
        ];
    }

    /** Los datos que lleva cualquier documento, después de los suyos. */
    productFacts() {
        return [
            ["Fecha", new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(this.created)],
            ["Extensión", `${this.product.name} ${this.product.version}`]
        ];
    }

    /** Los apartados siguientes vuelven a numerarse desde uno. */
    restartHeadings() {
        this.#sections = 0;
    }

    /** Título de apartado, numerado. La nota va a la derecha. */
    heading(title, note = "", color = BLUE) {
        this.#sections += 1;
        const text = `${this.#sections}. ${title}`;
        const titleStyle = style(BOLD, 13);
        const label = this.labels(text, titleStyle, note, style(REGULAR, 9, MUTED), WIDTH, 20);
        // Un título largo sin nota ocupa varias líneas en lugar de cortarse.
        const lines = note === "" ? this.text(text, titleStyle, { keep: true }) : [];

        if (lines.length > 1) {
            return [gap(18, { keep: true }), ...lines, underline(4, 0, color), gap(8, { keep: true })];
        }

        return [
            gap(18, { keep: true }),
            {
                ...underline(24, 21.2, color),
                draw(page, x, y) {
                    label.draw(page, x, y);
                    underline(24, 21.2, color).draw(page, x, y);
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

    bullets(values, width = WIDTH) {
        const left = 12;

        return values.flatMap(value => [
            ...beside(
                this.text("•", { ...BODY, color: BLUE }, { width: left }),
                this.text(value, BODY, { width: width - left }),
                left
            ),
            gap(2.5)
        ]);
    }

    /**
     * Una tabla de dos columnas con encabezados. Si continúa en otra página,
     * los encabezados se repiten.
     *
     * @param {readonly [string, string]} columns
     * @param {{ name: string, content: (width: number) => object[] }[]} rows
     *   `content` devuelve las filas de texto de la segunda celda en ese ancho.
     * @param {number} [firstWidth]
     */
    table(columns, rows, firstWidth = 140) {
        const widths = [firstWidth - 2 * CELL.x, WIDTH - firstWidth - 2 * CELL.x];
        const space = { height: CELL.y, draw() {} };
        const cells = (first, second) => indent([space, ...beside(first, second, firstWidth), space], CELL.x);
        const headerCells = stack(cells(
            ...columns.map((title, index) => this.text(title, BODY_BOLD, { width: widths[index] }))
        ));
        const table = {
            header: {
                height: headerCells.height,
                keep: true,
                draw(page, x, y) {
                    page.rectangle({ x, y, width: WIDTH, height: headerCells.height, fill: PANEL });
                    drawColumns(page, x, y, headerCells.height, firstWidth);
                    drawRule(page, x, y);
                    // La necesita si sigue una fila que ya empezó en la página anterior.
                    drawRule(page, x, y + headerCells.height);
                    headerCells.draw(page, x, y);
                }
            },
            close: drawRule
        };
        const body = rows.flatMap(({ name, content }) => {
            const lines = cells(this.text(name, BODY, { width: widths[0] }), withoutLastGap(content(widths[1])));
            const isWhole = lines.reduce((total, { height }) => total + height, 0) <= WHOLE_ROW_HEIGHT;
            const last = lines.length - 1;

            return lines.map((line, index) => ({
                ...line,
                // Una fila larga conserva juntas sus dos primeras y últimas líneas.
                keep: index < last && (isWhole || index < 2 || index >= last - 2 || line.keep === true),
                draw(page, x, y) {
                    drawColumns(page, x, y, line.height, firstWidth);

                    if (index === 0) {
                        drawRule(page, x, y);
                    }

                    line.draw(page, x, y);
                }
            }));
        });

        return [table.header, ...body, { height: 0, draw: drawRule }].map((row, index, all) => ({
            ...row, table, keep: row.keep === true || index === all.length - 2
        }));
    }

    /** Datos en un recuadro, por columnas: `[nombre, valor]`. */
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

    text(value, textStyle, { width = WIDTH, ...options } = {}) {
        return textRows(this.shaper, value, textStyle, width, options);
    }

    #drawHeader(page) {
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
        drawCells(page, this.shaper.shape(this.documentType, NOTE), text, top + 26);
        place(this.context[0], style(BOLD, 8.5), top + 13);
        place(this.context[1], NOTE, top + 26);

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

    #drawFooter(page, number, count) {
        const y = PAGE.height - 28;
        const total = this.shaper.shape(`Página ${number} de ${count}`, style(REGULAR, 8, MUTED));

        page.line(MARGIN, y - 13, PAGE.width - MARGIN, y - 13, { color: LINE, lineWidth: 0.75 });
        drawCells(page, this.shaper.shape(
            `Generado con ${this.product.name} ${this.product.version}`, style(REGULAR, 8, MUTED)
        ), MARGIN, y);
        drawCells(page, total, PAGE.width - MARGIN - widthOf(total), y);
    }
}

/** La raya bajo un título, con su comienzo en color. */
function underline(height, top, color) {
    return {
        height,
        keep: true,
        draw(page, x, y) {
            page.line(x, y + top + 0.8, x + WIDTH, y + top + 0.8, { color: LINE, lineWidth: 0.75 });
            page.rectangle({ x, y: y + top, width: 30, height: 1.6, fill: color });
        }
    };
}

function drawColumns(page, x, y, height, firstWidth) {
    for (const left of [0, firstWidth, WIDTH - CELL.line]) {
        // Un poco más alto que la fila: así no se ven cortes entre líneas.
        page.rectangle({ x: x + left, y, width: CELL.line, height: height + 0.3, fill: LINE });
    }
}

function drawRule(page, x, y) {
    page.rectangle({ x, y, width: WIDTH, height: CELL.line, fill: LINE });
}

function withoutLastGap(rows) {
    return rows.at(-1)?.gap ? rows.slice(0, -1) : rows;
}
