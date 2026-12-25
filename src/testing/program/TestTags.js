import { readCommentLines, SourceText } from "../../language/CommentLines.js";
import { findCommentRanges, maskComments } from "../../language/SourceComments.js";
import { foldText } from "../../text/TextSearch.js";

export const TEST_TAGS_LABEL = "@etiquetas";

// También la forma en singular, que es un descuido y se avisa.
const LABEL = /^@(etiquetas?)(?![\p{L}\p{N}_-])/u;
const LINE_LABEL = /^\/\/\s*@etiquetas?(?![\p{L}\p{N}_-])/u;
const TAG = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;

/**
 * Las líneas `@etiquetas humo, integracion` de los comentarios de bloque.
 * Agrupan pruebas para ejecutar sólo esas, y se leen sin ejecutar nada. Son
 * palabras libres: ninguna tiene un significado propio.
 *
 * @typedef {{ startLine: number, startColumn: number, endLine: number, endColumn: number }} Location
 * @typedef {{ kind: "singular"|"empty"|"invalid"|"line-comment", text: string, location: Location }} TagProblem
 * @typedef {{ tags: readonly string[], location: Location, target: Location|null }} TagLine
 *   `tags` van en minúsculas y sin acentos, para que «Integración» e
 *   «integracion» sean la misma. `target` es donde empieza el código que sigue.
 *
 * @param {string} sourceCode
 * @returns {Readonly<{
 *   lines: readonly TagLine[],
 *   problems: readonly TagProblem[],
 *   marks: readonly { kind: "label"|"symbol"|"tag", location: Location }[]
 * }>}
 */
export function readTestTags(sourceCode) {
    const source = String(sourceCode ?? "");
    const lines = [];
    const problems = [];
    const marks = [];

    if (!source.includes("@etiqueta")) {
        return Object.freeze({ lines, problems, marks });
    }

    const text = new SourceText(source);
    const code = maskComments(source);
    const locate = (offset, length) => text.locate(offset, offset + length);

    for (const comment of findCommentRanges(source)) {
        if (comment.kind === "line") {
            const label = LINE_LABEL.exec(source.slice(comment.startOffset, comment.endOffset))?.[0];

            if (label != null) {
                problems.push({ kind: "line-comment", text: label, location: locate(comment.startOffset, label.length) });
            }
            continue;
        }
        // Uno sin cerrar ya es un error léxico.
        if (!comment.terminated) { continue; }

        for (const line of readCommentLines(text, comment)) {
            const [label, name] = LABEL.exec(line.text) ?? [];

            if (label == null) { continue; }

            const location = locate(line.offset, label.length);

            if (name !== "etiquetas") {
                problems.push({ kind: "singular", text: label, location });
                continue;
            }

            marks.push({ kind: "label", location });
            const tags = new Set();
            let offset = line.offset + label.length;
            const parts = line.text.slice(label.length).split(",");

            parts.forEach((part, index) => {
                const word = part.trim();
                const start = offset + part.length - part.trimStart().length;

                if (TAG.test(word)) {
                    tags.add(foldText(word));
                    marks.push({ kind: "tag", location: locate(start, word.length) });
                } else if (word !== "") {
                    problems.push({ kind: "invalid", text: word, location: locate(start, word.length) });
                }
                offset += part.length + 1;
                if (index < parts.length - 1) {
                    marks.push({ kind: "symbol", location: locate(offset - 1, 1) });
                }
            });

            if (parts.every(part => part.trim() === "")) {
                problems.push({ kind: "empty", text: label, location });
            }

            const next = /\S/gu;
            next.lastIndex = comment.endOffset;
            const target = next.exec(code);

            lines.push({
                tags: Object.freeze([...tags]),
                location,
                target: target == null ? null : locate(target.index, 1)
            });
        }
    }

    return Object.freeze({ lines: Object.freeze(lines), problems: Object.freeze(problems), marks: Object.freeze(marks) });
}
