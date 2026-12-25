import { findCommentRanges, maskComments } from "../SourceComments.js";
import { scanIncludeHeader, skipSpaceAndComments } from "./IncludeHeader.js";

/**
 * Ediciones de texto de la cabecera de inclusiones, que comparten el editor y
 * el diagramador. Trabajan sobre el texto: funcionan aunque el resto del
 * código tenga errores. `endOffset` es exclusivo.
 *
 * @typedef {{ startOffset: number, endOffset: number, newText: string }} TextEdit
 */

/**
 * Agrega una inclusión al final de la cabecera. Sin cabecera, la crea al
 * inicio del programa, después de un comentario de presentación del archivo.
 *
 * @param {string} sourceCode
 * @param {string} path
 * @returns {TextEdit}
 */
export function includeAdditionEdit(sourceCode, path) {
    return createIncludeAddition(sourceCode)(path);
}

/**
 * Lo mismo para probar varias rutas: el lugar se busca una vez.
 *
 * @param {string} sourceCode
 * @returns {(path: string) => TextEdit}
 */
export function createIncludeAddition(sourceCode) {
    const last = scanIncludeHeader(sourceCode).at(-1);
    const { startOffset, endOffset = startOffset, before = "", after = "" } = last == null
        ? placeHeader(sourceCode)
        : placeAfter(sourceCode, last);

    return path => ({ startOffset, endOffset, newText: `${before}incluir "${path}"${after}` });
}

/**
 * Quita una inclusión de la cabecera.
 *
 * @param {string} sourceCode
 * @param {{ startOffset: number, endOffset: number }} include
 * @param {boolean} onlyInclude es la única de la cabecera
 * @returns {TextEdit}
 */
export function includeRemovalEdit(sourceCode, include, onlyInclude) {
    const lineStart = sourceCode.lastIndexOf("\n", include.startOffset - 1) + 1;
    const lineEnd = contentEnd(sourceCode, include.endOffset);
    const before = sourceCode.slice(lineStart, include.startOffset);
    const after = sourceCode.slice(include.endOffset, lineEnd);

    if (before.trim() !== "" || !/^[ \t]*(?:\/\/.*)?$/u.test(after)) {
        // Comparte la línea con más código o con un comentario de bloque.
        return after.trim() === ""
            ? deletion(include.startOffset - trailingSpaces(before), lineEnd)
            : deletion(include.startOffset, include.endOffset + leadingSpaces(after));
    }

    let endOffset = lineEnd + breakLength(sourceCode, lineEnd);

    if (onlyInclude && /(?:^|\n)[ \t]*(?:\r?\n)?$/u.test(sourceCode.slice(0, lineStart))) {
        // Con la última inclusión se va la línea en blanco que la separaba.
        const blank = /^[ \t]*\r?\n/u.exec(sourceCode.slice(endOffset));

        endOffset += blank?.[0].length ?? 0;
    }

    return deletion(lineStart, endOffset);
}

/** Después de la última inclusión. */
function placeAfter(sourceCode, last) {
    const eol = lineBreak(sourceCode);
    const lineEnd = contentEnd(sourceCode, last.endOffset);
    const line = sourceCode.slice(last.endOffset, lineEnd);
    const continuesComment = findCommentRanges(line).at(-1)?.terminated === false;

    if (maskComments(line).trim() === "" && !continuesComment) {
        // Tras el comentario que acompañe a la última inclusión.
        return { startOffset: lineEnd, before: eol };
    }

    // Sigue otra instrucción o un comentario de varias líneas: la nueva
    // inclusión va justo después de la última y el resto baja de línea.
    return {
        startOffset: last.endOffset,
        endOffset: last.endOffset + leadingSpaces(line),
        before: eol,
        after: eol
    };
}

/** Una cabecera nueva, al inicio del programa. */
function placeHeader(sourceCode) {
    const eol = lineBreak(sourceCode);
    const firstCode = skipSpaceAndComments(sourceCode);
    const presentation = findCommentRanges(sourceCode.slice(0, firstCode));

    if (presentation.length > 0) {
        if (firstCode === sourceCode.length) {
            // Solo hay comentarios: la cabecera va al final.
            return {
                startOffset: sourceCode.length,
                before: /\r?\n$/u.test(sourceCode) ? eol : eol + eol,
                after: eol
            };
        }

        // Un comentario separado del código por una línea en blanco presenta
        // el archivo y se queda arriba. Uno pegado al código le pertenece.
        for (const comment of presentation) {
            const gap = /^[ \t]*\r?\n[ \t]*\r?\n/u.exec(sourceCode.slice(comment.endOffset, firstCode));

            if (gap != null) {
                return { startOffset: comment.endOffset + gap[0].length, after: eol + eol };
            }
        }
    }

    const separated = sourceCode === "" || /^[ \t]*\r?\n/u.test(sourceCode);

    return { startOffset: 0, after: eol + (separated ? "" : eol) };
}

function deletion(startOffset, endOffset) {
    return { startOffset, endOffset, newText: "" };
}

function lineBreak(sourceCode) {
    return sourceCode.includes("\r\n") ? "\r\n" : "\n";
}

/** Fin de la línea de `offset`, sin su salto. */
function contentEnd(sourceCode, offset) {
    const newline = sourceCode.indexOf("\n", offset);

    if (newline < 0) {
        return sourceCode.length;
    }

    return sourceCode[newline - 1] === "\r" && newline - 1 >= offset
        ? newline - 1
        : newline;
}

function breakLength(sourceCode, offset) {
    return /^\r?\n/u.exec(sourceCode.slice(offset))?.[0].length ?? 0;
}

function leadingSpaces(text) {
    return text.length - text.trimStart().length;
}

function trailingSpaces(text) {
    return text.length - text.trimEnd().length;
}
