import { STRING_LITERAL_PATTERN, UNTERMINATED_STRING_PATTERN } from "./StringLiteralSemantics.js";

/**
 * Localiza comentarios en el texto fuente sin depender de que el documento
 * sea válido. Sigue las mismas reglas que el lexer en cada posición:
 *
 *  - `//` comenta hasta el final de la línea;
 *  - `/*` comenta hasta el primer `*\/`, sin anidamiento; si no hay cierre,
 *    hasta el final del documento;
 *  - dentro de una cadena no hay comentarios; termina en su línea, aunque le
 *    falten las comillas de cierre;
 *  - un `*\/` suelto no abre nada y su `/` no inicia un comentario.
 *
 * Las posiciones son desplazamientos en el texto; `endOffset` es exclusivo.
 */

const STRING_LITERAL = new RegExp(
    `${STRING_LITERAL_PATTERN.source}|${UNTERMINATED_STRING_PATTERN.source}`, "y");

/**
 * @param {string} sourceCode
 * @returns {readonly {kind: "line" | "block", startOffset: number, endOffset: number, terminated: boolean}[]}
 */
export function findCommentRanges(sourceCode) {
    const source = String(sourceCode ?? "");
    const ranges = [];
    let index = 0;

    while (index < source.length) {
        const character = source[index];
        const next = source[index + 1];

        if (character === "/" && next === "/") {
            const end = findLineEnd(source, index);
            ranges.push(range("line", index, end, true));
            index = end;
            continue;
        }

        if (character === "/" && next === "*") {
            const close = source.indexOf("*/", index + 2);
            const end = close < 0 ? source.length : close + 2;
            ranges.push(range("block", index, end, close >= 0));
            index = end;
            continue;
        }

        if (character === "*" && next === "/") {
            index += 2;
            continue;
        }

        if (character === "\"") {
            STRING_LITERAL.lastIndex = index;
            index += STRING_LITERAL.exec(source)[0].length;
            continue;
        }

        index += 1;
    }

    return Object.freeze(ranges);
}

/**
 * Sustituye el contenido de los comentarios de bloque por espacios y conserva
 * los saltos de línea, de modo que las posiciones y los números de línea no
 * cambian. Los comentarios de línea se conservan.
 *
 * @param {string} sourceCode
 * @returns {string}
 */
export function maskBlockComments(sourceCode) {
    return maskComments(sourceCode, ["block"]);
}

/**
 * Como `maskBlockComments`, para los tipos indicados. Con ambos tipos, una
 * línea que queda en blanco sólo contenía comentarios.
 *
 * @param {string} sourceCode
 * @param {readonly ("line" | "block")[]} [kinds]
 * @returns {string}
 */
export function maskComments(sourceCode, kinds = ["line", "block"]) {
    const source = String(sourceCode ?? "");
    const blocks = findCommentRanges(source)
        .filter(comment => kinds.includes(comment.kind));

    if (blocks.length === 0) {
        return source;
    }

    let result = "";
    let cursor = 0;

    for (const block of blocks) {
        result += source.slice(cursor, block.startOffset) +
            source
                .slice(block.startOffset, block.endOffset)
                .replace(/[^\r\n]/gu, " ");
        cursor = block.endOffset;
    }

    return result + source.slice(cursor);
}

/**
 * Números de línea, desde 1, que empiezan dentro de un comentario de bloque
 * abierto en una línea anterior. Esas líneas pertenecen al comentario: su
 * sangría no tiene significado y no deben separarse de su apertura.
 *
 * @param {string} sourceCode
 * @returns {ReadonlySet<number>}
 */
export function findBlockCommentContinuationLines(sourceCode) {
    const source = String(sourceCode ?? "");
    const lines = new Set();
    const blocks = findCommentRanges(source)
        .filter(comment => comment.kind === "block");

    if (blocks.length === 0) {
        return lines;
    }

    let lineNumber = 1;
    let blockIndex = 0;

    for (let index = 0; index < source.length; index += 1) {
        if (source[index] !== "\n") {
            continue;
        }

        lineNumber += 1;
        const lineStart = index + 1;

        while (
            blockIndex < blocks.length &&
            blocks[blockIndex].endOffset <= lineStart
        ) {
            blockIndex += 1;
        }

        const block = blocks[blockIndex];

        if (block && block.startOffset < lineStart) {
            lines.add(lineNumber);
        }
    }

    return lines;
}

function findLineEnd(source, start) {
    for (let index = start; index < source.length; index += 1) {
        if (source[index] === "\n" || source[index] === "\r") {
            return index;
        }
    }

    return source.length;
}

function range(kind, startOffset, endOffset, terminated) {
    return Object.freeze({
        kind,
        startOffset,
        endOffset,
        terminated
    });
}
