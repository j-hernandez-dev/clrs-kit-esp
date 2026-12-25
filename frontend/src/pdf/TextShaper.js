import { StandardFont } from "./StandardFont.js";

const SUPERSCRIPTS = /[\u2070-\u207F\u1D2C-\u1D61]/u;
const SUBSCRIPTS = /[\u2080-\u209C\u1D62-\u1D6A]/u;
/** Tamaño y altura de un índice respecto del texto que lo rodea. */
const SCRIPT_SCALE = 0.68;
const SUPERSCRIPT_RISE = 0.34;
const SUBSCRIPT_RISE = -0.14;
const MONOSPACE_ADVANCE = 0.6;
/** Tras estos signos se puede partir un nombre que no cabe en la línea. */
const SOFT_BREAK = /[_(,./\\]/u;

/** Fuentes del cuerpo del documento. */
export const TextFont = Object.freeze({
    REGULAR: new StandardFont("Helvetica"),
    BOLD: new StandardFont("Helvetica-Bold"),
    CODE: new StandardFont("Courier"),
    CODE_BOLD: new StandardFont("Courier-Bold")
});

/**
 * Convierte texto en celdas medidas, una por carácter. Lo que las fuentes
 * estándar no tienen (Θ, ≤, →…) sale de las de KaTeX; lo que tampoco está
 * ahí se dibuja como imagen con las fuentes del sistema.
 */
export class TextShaper {
    #symbols;

    #rasterize;

    #images = new Map();

    /**
     * @param {{
     *   symbols: import("./TrueTypeFont.js").TrueTypeFont[],
     *   rasterize?: (character: string, style: { bold: boolean, code: boolean }) =>
     *     { image: object, advance: number, ascent: number, descent: number }|null
     * }} sources
     */
    constructor({ symbols, rasterize = () => null }) {
        this.#symbols = symbols;
        this.#rasterize = rasterize;
    }

    /** @param {{ font: StandardFont, size: number, color: number[] }} style */
    shape(text, style) {
        return Array.from(String(text ?? "").normalize("NFC").replaceAll("\t", "    "))
            .filter(character => !/[\p{Cc}\p{Cf}]/u.test(character))
            .map(character => this.#cell(character, style));
    }

    /** Ancho del texto en una sola línea. */
    measure(text, style) {
        return widthOf(this.shape(text, style));
    }

    #cell(character, style) {
        const { font, size, color } = style;
        const cell = this.#glyphCell(character, font, size) ??
            this.#scriptCell(character, font, size) ??
            this.#imageCell(character, font, size) ??
            this.#glyphCell("?", font, size);

        return { ...cell, color, space: character === " ", soft: SOFT_BREAK.test(character) };
    }

    #glyphCell(character, font, size) {
        const codePoint = character.codePointAt(0);
        const code = isCode(font);

        for (const candidate of [font, ...this.#symbols]) {
            const glyph = candidate.glyph(codePoint);
            if (glyph == null) { continue; }

            const advance = candidate.advance(glyph) / 1000;
            // En el código, un símbolo de otra fuente ocupa una columna.
            const scale = code && candidate !== font
                ? Math.min(1, MONOSPACE_ADVANCE / advance)
                : 1;
            const width = code ? MONOSPACE_ADVANCE * size : advance * size;

            return {
                font: candidate,
                codePoint,
                size: size * scale,
                width,
                offset: (width - advance * size * scale) / 2,
                rise: 0
            };
        }

        return null;
    }

    #scriptCell(character, font, size) {
        const superscript = SUPERSCRIPTS.test(character);
        if (!superscript && !SUBSCRIPTS.test(character)) { return null; }

        const base = character.normalize("NFKC");
        const cell = base === character
            ? null
            : this.#glyphCell(base, font, size * SCRIPT_SCALE);

        return cell == null
            ? null
            : { ...cell, rise: size * (superscript ? SUPERSCRIPT_RISE : SUBSCRIPT_RISE) };
    }

    #imageCell(character, font, size) {
        const style = { bold: font.name.endsWith("Bold"), code: isCode(font) };
        const key = `${font.name} ${character}`;
        if (!this.#images.has(key)) { this.#images.set(key, this.#rasterize(character, style)); }

        const drawing = this.#images.get(key);
        return drawing == null
            ? null
            : { drawing, size, width: drawing.advance * size, offset: 0, rise: 0 };
    }
}

export function widthOf(cells) {
    return cells.reduce((width, cell) => width + cell.width, 0);
}

/**
 * Reparte las celdas en líneas que caben en `width`. Corta en los espacios y
 * sólo parte una palabra cuando ella sola no cabe. Las líneas que siguen a la
 * primera disponen de `hang` puntos menos.
 */
export function breakLines(cells, width, hang = 0) {
    const lines = [];
    let start = 0;

    do {
        let end = start;
        let used = 0;
        let gap = -1;
        let soft = -1;
        let word = false;
        const available = lines.length === 0 ? width : width - hang;

        while (end < cells.length && (used + cells[end].width <= available || end === start)) {
            used += cells[end].width;
            if (!cells[end].space) {
                word = true;
            } else if (word) {
                gap = end;
            }
            end += 1;
            if (cells[end - 1].soft) { soft = end; }
        }

        if (end < cells.length && !cells[end].space && Math.max(gap, soft) > start) { end = gap > start ? gap : soft; }

        lines.push(trimEnd(cells.slice(start, end)));
        while (end < cells.length && cells[end].space) { end += 1; }
        start = end;
    } while (start < cells.length);

    return lines;
}

/** Recorta a una línea y termina en «…» si no cabe. */
export function truncate(cells, width, ellipsis) {
    if (widthOf(cells) <= width) { return cells; }

    let used = widthOf(ellipsis);
    let end = 0;
    while (end < cells.length && used + cells[end].width <= width) {
        used += cells[end].width;
        end += 1;
    }

    return [...trimEnd(cells.slice(0, end)), ...ellipsis];
}

/** Dibuja celdas sobre la línea base `y`. En vertical avanzan hacia arriba. */
export function drawCells(page, cells, x, y, { vertical = false } = {}) {
    let position = 0;
    let run = null;
    const flush = () => {
        if (run == null) { return; }
        page.glyphs(run.font, run.codePoints, {
            x: vertical ? x : x + run.start,
            y: vertical ? y - run.start : y - run.rise,
            size: run.size,
            color: run.color,
            vertical
        });
        run = null;
    };

    for (const cell of cells) {
        if (cell.drawing != null) {
            flush();
            const { image, advance, ascent, descent } = cell.drawing;
            if (!vertical) {
                page.image(image, {
                    x: x + position,
                    y: y - ascent * cell.size,
                    width: advance * cell.size,
                    height: (ascent + descent) * cell.size
                });
            }
        } else {
            const continues = run != null && cell.offset === 0 && run.font === cell.font &&
                run.size === cell.size && run.rise === cell.rise && run.color === cell.color;
            if (!continues) {
                flush();
                run = {
                    font: cell.font, size: cell.size, rise: cell.rise, color: cell.color,
                    start: position + cell.offset, codePoints: []
                };
            }
            run.codePoints.push(cell.codePoint);
            if (cell.offset !== 0) { flush(); }
        }
        position += cell.width;
    }
    flush();

    if (!vertical) {
        drawLinks(page, cells, x, y);
    }
}

/** Un rectángulo por cada tramo seguido de celdas con el mismo enlace. */
function drawLinks(page, cells, x, y) {
    let position = x;
    let start = x;

    cells.forEach((cell, index) => {
        const { link, width, size } = cell;

        if (link !== cells[index - 1]?.link) {
            start = position;
        }

        position += width;

        if (link != null && link !== cells[index + 1]?.link) {
            page.link(link, { x: start, y: y - size, width: position - start, height: size * 1.3 });
        }
    });
}

function isCode(font) {
    return font.name.startsWith("Courier");
}

function trimEnd(cells) {
    let end = cells.length;
    while (end > 0 && cells[end - 1].space) { end -= 1; }
    return cells.slice(0, end);
}
