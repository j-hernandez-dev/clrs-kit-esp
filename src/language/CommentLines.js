/**
 * Líneas de un comentario de bloque, sin sus delimitadores ni los `*` que
 * decoran el margen. La sangría se mide en columnas del archivo, con las
 * mismas tabulaciones que el lexer, y un `*` de adorno cuenta como un espacio.
 *
 * @typedef {{ text: string, offset: number, indent: number }} CommentLine
 *   `text` no lleva espacios alrededor y está vacío en una línea en blanco.
 */

const TAB_WIDTH = 4;

/** Convierte desplazamientos de un texto en ubicaciones y sangrías. */
export class SourceText {
    #starts = [0];

    /** @param {string} source */
    constructor(source) {
        this.source = source;

        for (const { index, 0: newline } of source.matchAll(/\r\n?|\n/gu)) {
            this.#starts.push(index + newline.length);
        }
    }

    /**
     * Líneas y columnas desde 1; `endColumn` es la del último carácter, como
     * en las ubicaciones del AST.
     */
    locate(startOffset, endOffset) {
        const start = this.#lineAt(startOffset);
        const last = Math.max(startOffset, endOffset - 1);
        const end = this.#lineAt(last);

        return Object.freeze({
            startLine: start + 1,
            startColumn: startOffset - this.#starts[start] + 1,
            endLine: end + 1,
            endColumn: last - this.#starts[end] + 1
        });
    }

    /** Desplazamiento de una línea y una columna; fuera del texto, el del extremo más cercano. */
    offsetAt({ line, column }) {
        const index = Math.min(Math.max(line, 1), this.#starts.length) - 1;

        return Math.min(this.#starts[index] + Math.max(column, 1) - 1, this.#starts[index + 1] ?? this.source.length, this.source.length);
    }

    /** Desplazamiento en que empieza la línea de `offset`. */
    lineStart(offset) {
        return this.#starts[this.#lineAt(offset)];
    }

    /** Ancho del texto de la línea que hay antes de `offset`. */
    widthBefore(offset) {
        let width = 0;

        for (let index = this.lineStart(offset); index < offset; index += 1) {
            width += this.source[index] === "\t" ? TAB_WIDTH - (width % TAB_WIDTH) : 1;
        }

        return width;
    }

    #lineAt(offset) {
        let low = 0;
        let high = this.#starts.length - 1;

        while (low < high) {
            const middle = Math.ceil((low + high) / 2);

            if (this.#starts[middle] <= offset) {
                low = middle;
            } else {
                high = middle - 1;
            }
        }

        return low;
    }
}

/**
 * @param {SourceText} text
 * @param {{ startOffset: number, endOffset: number }} comment un comentario de bloque cerrado
 * @param {(line: CommentLine) => boolean} [isMark] si una línea empieza un apartado; ver `openingIndent`
 * @returns {CommentLine[]}
 */
export function readCommentLines(text, { startOffset, endOffset }, isMark = () => false) {
    const start = startOffset + 2;
    const content = blankDecoration(text.source.slice(start, endOffset - 2));
    const lines = [];
    let offset = start;

    // Con el separador capturado, los elementos impares son saltos de línea.
    content.split(/(\r\n?|\n)/u).forEach((part, index) => {
        if (index % 2 === 0) {
            lines.push(commentLine(text, part, offset));
        }

        offset += part.length;
    });

    const [first, ...rest] = lines;

    if (first.text !== "") {
        first.indent = openingIndent(first, rest, text.widthBefore(startOffset), isMark);
    }

    return lines;
}

/** @returns {CommentLine} */
export function commentLine(text, part, start) {
    const trimmed = part.trim();
    const offset = start + part.length - part.trimStart().length;

    return { text: trimmed, offset, indent: trimmed === "" ? 0 : text.widthBefore(offset) };
}

/**
 * Lo que se escribe junto a `/*` está a la altura del comentario. Si es una
 * marca y debajo sigue otra, las dos están al mismo nivel, se hayan
 * alineado o no: `/* #id RF-001`.
 */
function openingIndent(first, rest, commentIndent, isMark) {
    const next = rest.find(line => line.text !== "");

    return next != null && isMark(first) && isMark(next)
        ? next.indent
        : commentIndent;
}

/** Sustituye por espacios los `*` de `/**`, del margen y de `**\/`. */
function blankDecoration(content) {
    const body = content
        .replace(/^\*+/u, blank)
        .replace(/(?<=^|\s)\*+$/u, blank);
    const decorated = /^[^\r\n]*[\r\n]\s*\*(?:\s|$)/u.test(body);

    return decorated
        ? body.replace(/^[ \t]*\*+(?=\s|$)/gmu, blank)
        : body;
}

function blank(match) {
    return match.replace(/\S/gu, " ");
}
