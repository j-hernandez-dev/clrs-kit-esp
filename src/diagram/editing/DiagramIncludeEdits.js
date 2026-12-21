import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { findCommentRanges, maskComments } from "../../language/SourceComments.js";
import { scanIncludeHeader } from "../../language/linking/IncludeHeader.js";
import { applyEdit } from "./DiagramTextLayout.js";

/** Operaciones sobre la cabecera; no pertenecen a ninguna figura. */
export const DIAGRAM_INCLUDE_OPERATIONS = Object.freeze({
    ADD: "include-add",
    REMOVE: "include-remove"
});

/**
 * Agrega una inclusión al final de la cabecera. Sin cabecera, la crea al
 * inicio del programa, después de un comentario de presentación del archivo.
 *
 * Trabaja sobre el texto: funciona aunque el resto del código tenga errores.
 *
 * @param {{ sourceCode: string, path: string, documentVersion: number }} request
 */
export function planIncludeAddition({ sourceCode, path, documentVersion }) {
    const header = scanIncludeHeader(sourceCode);
    const statement = `incluir "${path}"`;
    const edit = header.length === 0
        ? createHeader(sourceCode, statement)
        : appendToHeader(sourceCode, header.at(-1), statement);

    return createPlan({
        operation: DIAGRAM_INCLUDE_OPERATIONS.ADD,
        sourceCode,
        documentVersion,
        edit,
        expected: [...header.map(include => include.path), path]
    });
}

/**
 * Quita una inclusión. `path` confirma que la posición sigue siendo la que
 * se mostró.
 *
 * @param {{ sourceCode: string, index: number, path: string, documentVersion: number }} request
 */
export function planIncludeRemoval({ sourceCode, index, path, documentVersion }) {
    const header = scanIncludeHeader(sourceCode);
    const include = header[index];

    if (include == null || include.path !== path) {
        throw DiagramEditingError.staleDocument();
    }

    return createPlan({
        operation: DIAGRAM_INCLUDE_OPERATIONS.REMOVE,
        sourceCode,
        documentVersion,
        edit: removeInclude(sourceCode, include, header.length === 1),
        expected: header.filter(item => item !== include).map(item => item.path)
    });
}

function createPlan({ operation, sourceCode, documentVersion, edit, expected }) {
    const actual = scanIncludeHeader(applyEdit(sourceCode, edit)).map(include => include.path);

    if (actual.length !== expected.length || actual.some((path, index) => path !== expected[index])) {
        throw DiagramEditingError.invalidResult([{
            code: "CLRS_DIAGRAM_INCLUDE_HEADER_CHANGED",
            publicMessage: "La edición cambiaría otras inclusiones de la cabecera."
        }]);
    }

    return Object.freeze({
        schemaVersion: 1,
        operation,
        expectedDocumentVersion: documentVersion,
        sourceOrigin: Object.freeze({ startLine: 1, startColumn: 1 }),
        edits: Object.freeze([Object.freeze({
            ...edit,
            expectedText: sourceCode.slice(edit.startOffset, edit.endOffset)
        })])
    });
}

function appendToHeader(sourceCode, last, statement) {
    const eol = lineBreak(sourceCode);
    const lineEnd = contentEnd(sourceCode, last.endOffset);
    const code = maskComments(sourceCode).slice(last.endOffset, lineEnd);
    const insideComment = findCommentRanges(sourceCode).some(comment =>
        comment.kind === "block" &&
        comment.startOffset < lineEnd &&
        comment.endOffset > lineEnd);

    if (code.trim() === "" && !insideComment) {
        // Tras el comentario que acompañe a la última inclusión.
        return insertion(lineEnd, eol + statement);
    }

    // Sigue otra instrucción o un comentario de varias líneas: la nueva
    // inclusión va justo después de la última y el resto baja de línea.
    const rest = last.endOffset + leadingSpaces(sourceCode.slice(last.endOffset, lineEnd));

    return {
        startOffset: last.endOffset,
        endOffset: rest,
        newText: eol + statement + eol
    };
}

function createHeader(sourceCode, statement) {
    const eol = lineBreak(sourceCode);
    const firstCode = maskComments(sourceCode).search(/\S/u);
    const presentation = findCommentRanges(sourceCode)
        .filter(comment => firstCode < 0 || comment.endOffset <= firstCode);

    if (presentation.length > 0) {
        if (firstCode < 0) {
            // Solo hay comentarios: la cabecera va al final.
            const separator = /\r?\n$/u.test(sourceCode) ? eol : eol + eol;

            return insertion(sourceCode.length, separator + statement + eol);
        }

        // Un comentario separado del código por una línea en blanco presenta
        // el archivo y se queda arriba. Uno pegado al código le pertenece.
        for (const comment of presentation) {
            const gap = /^[ \t]*\r?\n[ \t]*\r?\n/u.exec(sourceCode.slice(comment.endOffset));

            if (gap != null) {
                return insertion(comment.endOffset + gap[0].length, statement + eol + eol);
            }
        }
    }

    const separated = sourceCode === "" || /^[ \t]*\r?\n/u.test(sourceCode);

    return insertion(0, statement + eol + (separated ? "" : eol));
}

function removeInclude(sourceCode, include, onlyInclude) {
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

function insertion(offset, newText) {
    return { startOffset: offset, endOffset: offset, newText };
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
