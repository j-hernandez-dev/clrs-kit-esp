/** Por debajo de esta escala una fórmula ya no se lee: se escribe como texto. */
const MINIMUM_SCALE = 0.6;
/** Lectura de las líneas que siguen a la primera, que ya lleva todo el texto. */
const CONTINUATION = "\u200B";
const OPERATORS = new Set(["+", "−", "⋅", "=", ","]);

/**
 * Filas de una fórmula medida con `measureFormula`, o null si no se puede
 * mostrar en ese ancho. Se reparte en líneas y sólo se reduce cuando un
 * trozo que no se puede partir es más ancho que la línea.
 *
 * @param {{ width: number, ascent: number, descent: number, glyphs: object[], rules: object[], paths: object[] }[]|null} parts
 * @param {{ text: string, size: number, width: number, color: number[], fonts: Map<string, object> }} options
 */
export function formulaRows(measured, { text, size, width, color, fonts }) {
    if (measured == null) { return null; }

    const parts = measured.flatMap(part => part.width * size > width ? splitPart(part) : [part]);

    const widest = Math.max(...parts.map(part => part.width)) * size;
    const scale = Math.min(1, width / widest);
    if (scale < MINIMUM_SCALE) { return null; }

    const drawnSize = size * scale;
    const lines = [];
    let used = Infinity;
    for (const part of parts) {
        const partWidth = part.width * drawnSize;
        // El margen evita un salto de línea por el redondeo de la escala.
        if (used + partWidth > width + 0.01) {
            lines.push([]);
            used = 0;
        }
        lines.at(-1).push(part);
        used += partWidth;
    }

    return lines.map((line, index) => {
        const ascent = Math.max(...line.map(part => part.ascent)) * drawnSize;
        const descent = Math.max(...line.map(part => part.descent)) * drawnSize;
        const spacing = drawnSize * 0.3;

        return {
            height: ascent + descent + spacing,
            draw(page, x, y) {
                // El texto completo se lee, busca y copia desde la primera línea.
                page.describe(index === 0 ? text : CONTINUATION, () => {
                    let position = x;
                    for (const part of line) {
                        drawPart(page, part, position, y + spacing / 2 + ascent, drawnSize, color, fonts);
                        position += part.width * drawnSize;
                    }
                });
            }
        };
    });
}

/**
 * Parte lo que KaTeX no divide, como el interior de un paréntesis, tras los
 * operadores y las comas que están a la altura de la línea.
 */
function splitPart(part) {
    const starts = part.glyphs.map(glyph => glyph.x);
    const cuts = part.glyphs
        .filter(glyph => OPERATORS.has(glyph.character) && Math.abs(glyph.y) < 0.01 && glyph.size > 0.95)
        .map(glyph => Math.min(...starts.filter(x => x > glyph.x)))
        .filter(cut => Number.isFinite(cut) && [...part.rules, ...part.paths.map(path => path.clip)]
            .every(box => box.x >= cut - 0.01 || box.x + box.width <= cut + 0.01));
    const edges = [0, ...cuts, part.width];

    return edges.slice(1).map((end, index) => {
        const start = edges[index];
        const last = end === part.width;
        const inside = x => (index === 0 || x >= start) && (last || x < end);
        const shift = box => ({ ...box, x: box.x - start });

        return {
            ...part,
            width: end - start,
            glyphs: part.glyphs.filter(glyph => inside(glyph.x)).map(shift),
            rules: part.rules.filter(rule => inside(rule.x)).map(shift),
            paths: part.paths.filter(path => inside(path.clip.x)).map(path => ({
                commands: path.commands.map(([command, ...values]) =>
                    [command, ...values.map((value, position) => position % 2 === 0 ? value - start : value)]),
                clip: shift(path.clip)
            }))
        };
    });
}

function drawPart(page, part, x, y, size, color, fonts) {
    for (const glyph of part.glyphs) {
        const codePoint = glyph.character.codePointAt(0);
        const font = [fonts.get(glyph.font), ...fonts.values()].find(candidate => candidate?.glyph(codePoint) != null);

        page.glyphs(font ?? fonts.values().next().value, [font == null ? 0x3F : codePoint], {
            x: x + glyph.x * size, y: y + glyph.y * size, size: glyph.size * size, color
        });
    }
    for (const rule of part.rules) {
        page.rectangle({
            x: x + rule.x * size, y: y + rule.y * size, width: rule.width * size, height: rule.height * size, fill: color
        });
    }
    for (const { commands, clip } of part.paths) {
        page.path(commands.map(([command, ...values]) => [
            command,
            ...values.map((value, index) => (index % 2 === 0 ? x : y) + value * size)
        ]), {
            fill: color,
            clip: { x: x + clip.x * size, y: y + clip.y * size, width: clip.width * size, height: clip.height * size }
        });
    }
}
