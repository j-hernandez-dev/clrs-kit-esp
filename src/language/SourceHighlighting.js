import { tokenizeSource } from "./LanguageFrontend.js";
import { findCommentRanges } from "./SourceComments.js";

/** Clases de texto de un fragmento resaltado. */
export const SourceTextKind = Object.freeze({
    PLAIN: "plain",
    KEYWORD: "keyword",
    FUNCTION: "function",
    NUMBER: "number",
    STRING: "string",
    COMMENT: "comment"
});

/**
 * Texto de una función, línea por línea, con la clase de cada tramo. Termina
 * en la última línea con código de la función: los comentarios que la separan
 * de la siguiente quedan fuera.
 *
 * @param {string} sourceCode Archivo completo donde está la función.
 * @param {{ startLine: number, startColumn: number, endLine?: number, endColumn?: number }|null} location
 * @returns {{ startLine: number, lines: { text: string, kind: string }[][] }|null}
 */
export function highlightFunctionSource(sourceCode, location) {
    if (typeof sourceCode !== "string" || !(location?.startLine > 0)) {
        return null;
    }

    const { startLine, endLine = Infinity, endColumn = Infinity } = location;
    // La sangría y los saltos de línea son tokens sin texto propio.
    const tokens = tokenizeSource(sourceCode).filter(token =>
        sourceCode.startsWith(token.image, token.startOffset) &&
        token.image.trim() !== "" &&
        token.startLine >= startLine &&
        (token.startLine < endLine ||
            (token.startLine === endLine && token.startColumn <= endColumn))
    );

    if (tokens.length === 0) {
        return null;
    }

    const marks = [
        ...tokens.map((token, index) => ({
            start: token.startOffset,
            end: token.startOffset + token.image.length,
            kind: kindOf(token, tokens[index + 1])
        })),
        ...findCommentRanges(sourceCode).map(comment => ({
            start: comment.startOffset,
            end: comment.endOffset,
            kind: SourceTextKind.COMMENT
        }))
    ].sort((left, right) => left.start - right.start);
    const last = tokens.at(-1);
    const lastLine = startLine + countLines(
        sourceCode.slice(
            lineOffset(sourceCode, startLine),
            last.startOffset + last.image.length
        )
    );
    const lines = [];
    let offset = lineOffset(sourceCode, startLine);

    for (let line = startLine; line <= lastLine; line += 1) {
        const end = lineEnd(sourceCode, offset);

        lines.push(splitLine(sourceCode, offset, end, marks));
        offset = nextLine(sourceCode, end);
    }

    return { startLine, lines };
}

function kindOf(token, next) {
    const name = token.tokenType.name;

    if (name === "StringLiteral") { return SourceTextKind.STRING; }
    if (name === "NumberLiteral" || name === "ScientificLiteral") { return SourceTextKind.NUMBER; }
    if (name === "Identifier") {
        return next?.tokenType.name === "LParen"
            ? SourceTextKind.FUNCTION
            : SourceTextKind.PLAIN;
    }

    // Las demás palabras son del lenguaje; el resto, operadores y signos.
    return /^\p{L}/u.test(token.image)
        ? SourceTextKind.KEYWORD
        : SourceTextKind.PLAIN;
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

        add(cursor, from, SourceTextKind.PLAIN);
        add(from, to, mark.kind);
        cursor = Math.max(cursor, to);
    }

    add(cursor, end, SourceTextKind.PLAIN);
    return spans;
}

function lineOffset(source, line) {
    let offset = 0;

    for (let current = 1; current < line; current += 1) {
        offset = nextLine(source, lineEnd(source, offset));
    }

    return offset;
}

function lineEnd(source, offset) {
    const end = source.slice(offset).search(/\r?\n/u);

    return end < 0 ? source.length : offset + end;
}

function nextLine(source, end) {
    return end + (source.startsWith("\r\n", end) ? 2 : 1);
}

function countLines(text) {
    return text.split("\n").length - 1;
}
