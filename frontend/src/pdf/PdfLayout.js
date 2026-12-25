import { breakLines, drawCells } from "./TextShaper.js";

/**
 * El contenido del documento es una lista de filas `{ height, draw(page, x, y) }`.
 * Una fila no se divide entre páginas. Con `keep` va siempre junto a la
 * siguiente; con `gap` es sólo separación y se omite al empezar una página.
 */
export function gap(height, { keep = false } = {}) {
    return { height, keep, gap: true, draw() {} };
}

/**
 * Una fila por línea de texto. `spans` puede ser un texto o tramos
 * `{ text, style, link }`; `hang` es la sangría de las líneas que siguen a la
 * primera, y `link`, el destino al que lleva un tramo.
 */
export function textRows(shaper, spans, style, width, { leading = 1.4, align = "left", hang = 0, keep = false } = {}) {
    const parts = typeof spans === "string" ? [{ text: spans }] : spans;
    const cells = parts.flatMap(part => {
        const shaped = shaper.shape(part.text, part.style ?? style);

        return part.link == null ? shaped : shaped.map(cell => ({ ...cell, link: part.link }));
    });
    const height = style.size * leading;

    return keepEnds(breakLines(cells, width, hang).map((line, index) => ({
        height,
        keep,
        draw(page, x, y) {
            const free = width - line.reduce((total, cell) => total + cell.width, 0);
            const shift = align === "right" ? free : index > 0 ? hang : 0;
            drawCells(page, line, x + shift, y + baseline(style.size, height));
        }
    })));
}

/** Evita que la primera o la última fila de un bloque quede sola en una página. */
export function keepEnds(rows) {
    return rows.map((row, index) =>
        index + 1 < rows.length && (index === 0 || index === rows.length - 2) ? { ...row, keep: true } : row);
}

/** Línea base que centra el texto en una fila de esa altura. */
export function baseline(size, height) {
    return height / 2 + size * 0.35;
}

/** Une filas en una sola, que ya no se divide entre páginas. */
export function stack(rows) {
    return {
        height: rows.reduce((total, row) => total + row.height, 0),
        draw(page, x, y) {
            let offset = y;
            for (const row of rows) {
                row.draw(page, x, offset);
                offset += row.height;
            }
        }
    };
}

export function indent(rows, distance) {
    return rows.map(row => ({
        ...row,
        draw: (page, x, y) => row.draw(page, x + distance, y)
    }));
}

/** Dibuja `paint(page, x, y, height)` detrás de cada fila. */
export function backdrop(rows, paint) {
    return rows.map(row => ({
        ...row,
        gap: false,
        draw(page, x, y) {
            paint(page, x, y, row.height);
            row.draw(page, x, y);
        }
    }));
}

/** Las mismas filas; la primera se puede enlazar con ese nombre. */
export function destination(name, [first, ...rest]) {
    return [{
        ...first,
        draw(page, x, y) {
            page.destination(name, y);
            first.draw(page, x, y);
        }
    }, ...rest];
}

/** Pone en paralelo dos listas de filas; cada fila resultante tiene una de cada una. */
export function beside(left, right, distance) {
    return Array.from({ length: Math.max(left.length, right.length) }, (_, index) => {
        const first = left[index];
        const second = right[index];

        return {
            height: Math.max(first?.height ?? 0, second?.height ?? 0),
            keep: first?.keep === true || second?.keep === true,
            draw(page, x, y) {
                first?.draw(page, x, y);
                second?.draw(page, x + distance, y);
            }
        };
    });
}

/**
 * Coloca las filas en páginas.
 *
 * Las filas de una tabla llevan todas el mismo `table`. Si la página termina
 * entre dos de ellas, `table.close` la cierra ahí y la siguiente empieza por
 * `table.header`.
 *
 * @param {{ addPage(): object }} document
 * @param {{ left: number, top: number, bottom: number }} frame
 */
export function paginate(document, rows, { left, top, bottom }) {
    let page = document.addPage();
    let y = top;
    let previous = null;
    const next = row => {
        const table = row.table != null && row.table === previous?.table ? row.table : null;

        table?.close(page, left, y);
        page = document.addPage();
        y = top;

        if (table != null) {
            table.header.draw(page, left, y);
            y += table.header.height;
        }
    };

    for (let index = 0; index < rows.length;) {
        let end = index;
        let height = rows[index].height;
        while (rows[end].keep && end + 1 < rows.length) {
            end += 1;
            height += rows[end].height;
        }

        if (y > top && y + height > bottom) { next(rows[index]); }
        for (; index <= end; index += 1) {
            const row = rows[index];
            if (row.gap && y === top) { continue; }
            // Un grupo más alto que la página se reparte por filas.
            if (y > top && y + row.height > bottom) { next(row); }
            row.draw(page, left, y);
            y += row.height;
            previous = row;
        }
    }
}
