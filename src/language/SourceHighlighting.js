import { SourceText } from "./CommentLines.js";
import { findCommentRanges, maskComments } from "./SourceComments.js";

/** Lo que no tiene ninguna clase: nombres de variables, operadores y signos. */
const PLAIN = "plain";

/**
 * Texto de una función, línea por línea, con la clase de cada tramo. Termina
 * en la última línea con código de la función: los comentarios que la separan
 * de la siguiente quedan fuera.
 *
 * @param {string|null} sourceCode Archivo completo donde está la función.
 * @param {{ startLine: number, startColumn: number, endLine?: number, endColumn?: number }|null} location
 * @param {readonly [line: number, column: number, length: number, kind: string][]} words Las palabras con color del archivo, en orden:
 *   `keyword`, `function`, `number` o `string`.
 * @returns {{ startLine: number, lines: { text: string, kind: string }[][] }|null}
 */
export function highlightFunctionSource(sourceCode, location, words) {
    if (typeof sourceCode !== "string" || !(location?.startLine > 0)) {
        return null;
    }

    const { startLine, endLine, endColumn } = location;
    const text = new SourceText(sourceCode);
    const start = text.offsetAt({ line: startLine, column: 1 });
    const end = endLine == null ? sourceCode.length : text.offsetAt({ line: endLine, column: endColumn + 1 });
    const code = maskComments(sourceCode).slice(start, end).trimEnd();

    if (code === "") {
        return null;
    }

    const lastLine = startLine + code.split("\n").length - 1;
    const marks = [
        ...words.filter(([line]) => line >= startLine && line <= lastLine).map(([line, column, length, kind]) => {
            const offset = text.offsetAt({ line, column });

            return { start: offset, end: offset + length, kind };
        }),
        ...findCommentRanges(sourceCode).map(({ startOffset, endOffset }) => ({ start: startOffset, end: endOffset, kind: "comment" }))
    ].sort((left, right) => left.start - right.start);
    const lines = [];

    for (let line = startLine; line <= lastLine; line += 1) {
        const offset = text.offsetAt({ line, column: 1 });
        const length = sourceCode.slice(offset).search(/\r?\n|$/u);

        lines.push(splitLine(sourceCode, offset, offset + length, marks));
    }

    return { startLine, lines };
}

function splitLine(source, start, end, marks) {
    const spans = [];
    const add = (from, to, kind) => {
        if (to <= from) { return; }
        const text = source.slice(from, to);
        if (spans.at(-1)?.kind === kind) {
            spans.at(-1).text += text;
        } else {
            spans.push({ text, kind });
        }
    };
    let cursor = start;

    for (const mark of marks) {
        if (mark.end <= cursor) { continue; }
        if (mark.start >= end) { break; }
        const from = Math.max(cursor, mark.start);
        const to = Math.min(end, mark.end);

        add(cursor, from, PLAIN);
        add(from, to, mark.kind);
        cursor = Math.max(cursor, to);
    }

    add(cursor, end, PLAIN);
    return spans;
}
