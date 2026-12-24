import { findCommentRanges } from "../language/SourceComments.js";
import { readCommentLines, SourceText } from "./CommentLines.js";
import { REQUIREMENT_LABELS, RequirementLabelRole } from "./RequirementLabels.js";

/** @typedef {import("./CommentLines.js").CommentLine} CommentLine */

const LABEL = /^@([a-z]+)/u;
const VALID_ID = /\bRN?F-\d{3}\b/gu;
const PARTIAL_ID = /^(?:[A-Za-z]+-?)?\d*$/u;
const LABELS_WITH_ID = ["id", "implementa", "verifica", "dependencias"];

/**
 * Qué se está escribiendo en una posición de un comentario de bloque.
 *
 * @typedef {{ kind: "mark"|"value"|"id", typed: string, startOffset: number, endOffset: number,
 *   isBlank: boolean, labels: readonly string[], hasTextAfter: boolean }} BaseContext
 *   `typed` es lo escrito entre los dos desplazamientos y `labels`, las
 *   etiquetas de las demás líneas del comentario.
 * @typedef {BaseContext & { kind: "mark", isInSection: boolean, acceptsColumns: boolean,
 *   sections: readonly string[], linePrefix: string,
 *   reindent: { startOffset: number, endOffset: number, newText: string }|null }} MarkContext
 *   Una marca, con su símbolo. `linePrefix` es lo que va antes de ella en su
 *   línea; `reindent` lo corrige si la marca quedaría como texto de otra.
 * @typedef {BaseContext & { kind: "value"|"id", label: string, ids: readonly string[] }} ValueContext
 *   El valor de `label`. `ids` son los identificadores que ya nombra.
 *
 * @param {string} source
 * @param {number} offset
 * @returns {MarkContext|ValueContext|null}
 */
export function findRequirementContext(source, offset) {
    const comment = findCommentRanges(source).find(({ kind, startOffset, endOffset, terminated }) =>
        kind === "block" && offset >= startOffset + 2 && offset <= (terminated ? endOffset - 2 : endOffset));

    if (comment == null) {
        return null;
    }

    const text = new SourceText(source);
    const lineStart = text.lineStart(offset);
    const lineEnd = offset + /^[^\r\n]*/u.exec(source.slice(offset))[0].length;
    // Mientras no se cierra, el comentario abarca el código que sigue: sólo
    // cuenta hasta la línea del cursor.
    const end = comment.terminated ? comment.endOffset - 2 : lineEnd;
    const lines = readCommentLines(text, { startOffset: comment.startOffset, endOffset: end + 2 });
    const current = lines.find(line => line.offset + line.text.length >= lineStart && line.offset <= lineEnd);
    const isBlank = current.text === "";
    const startOffset = isBlank ? offset : current.offset;

    if (offset < startOffset) {
        return null;
    }

    const typed = source.slice(startOffset, offset);
    const others = readMarks(lines.filter(line => line !== current));
    const before = others.filter(({ line }) => line.offset < current.offset);
    const { row, section } = findContainer(before, isBlank ? text.widthBefore(offset) : current.indent);
    const base = {
        endOffset: offset,
        isBlank,
        labels: others.flatMap(({ line }) => labelOf(line) ?? []),
        hasTextAfter: source.slice(offset, Math.min(lineEnd, end)).trim() !== ""
    };

    if (/^(?:@\p{L}*|#.*|&)$/u.test(typed) || (typed === "" && row == null)) {
        const isSection = typed.startsWith("#");
        const parent = isSection ? null : section;

        return {
            ...base,
            kind: "mark",
            typed,
            startOffset,
            isInSection: parent != null,
            acceptsColumns: !others.some(mark => mark.section === parent && mark.line.text.startsWith("&")) &&
                !before.some(mark => mark.section === parent && isRow(mark.line)),
            sections: others.filter(({ line }) => line.text.startsWith("#")).map(({ line }) => line.text.slice(1).trim()),
            ...placeMark(text, lineStart, startOffset, isSection ? section ?? row : row)
        };
    }

    // Las líneas de un valor o, en la propia línea, lo que sigue a la etiqueta.
    const owner = row ?? current;
    const label = labelOf(owner);
    const value = row == null ? /^@[a-z]+\s+(.*)$/u.exec(typed)?.[1] : typed.replace(/^-\s+/u, "");

    if (label == null || value == null || (row != null && label !== "dependencias")) {
        return null;
    }

    if (!LABELS_WITH_ID.includes(label)) {
        return { ...base, kind: "value", label, typed: value, startOffset: offset - value.length, ids: [] };
    }

    // Después de un identificador sólo puede seguir una nota.
    const item = label === "dependencias" ? value.split(",").at(-1).trimStart() : value;
    // Tampoco depende de sí mismo.
    const related = label === "dependencias"
        ? [...rowLines(lines, owner), ...lines.filter(line => labelOf(line) === "id")]
        : lines.filter(line => labelOf(line) === label);
    const named = related.map(line => line === current ? source.slice(current.offset, offset - item.length) : line.text);

    return !PARTIAL_ID.test(item) ? null : {
        ...base,
        kind: "id",
        label,
        typed: item,
        startOffset: offset - item.length,
        ids: named.flatMap(content => content.match(VALID_ID) ?? [])
    };
}

/**
 * Las marcas de esas líneas, cada una con su sección. Sigue las reglas de
 * sangría del lector.
 *
 * @param {CommentLine[]} lines
 * @returns {{ line: CommentLine, section: CommentLine|null }[]}
 */
function readMarks(lines) {
    const marks = [];
    let section = null;
    let row = null;

    for (const line of lines) {
        if (line.text === "" || (row != null && line.indent > row.indent)) {
            continue;
        }

        if (section != null && line.indent <= section.indent) {
            section = null;
        }

        row = line.text.startsWith("@") ? line : null;
        marks.push({ line, section });

        if (line.text.startsWith("#")) {
            section = line;
        }
    }

    return marks;
}

/** La fila y la sección que abarcarían una línea nueva con esa sangría. */
function findContainer(marks, indent) {
    const { line = null, section = null } = marks.at(-1) ?? {};
    const contains = owner => owner != null && indent > owner.indent;
    const isSection = line?.text.startsWith("#");

    return {
        row: line?.text.startsWith("@") && contains(line) ? line : null,
        section: [isSection ? line : section].find(contains) ?? null
    };
}

/** Lo que va antes de la marca: lo suyo o, dentro de otra, lo de esa otra. */
function placeMark(text, lineStart, startOffset, owner) {
    const linePrefix = owner == null
        ? text.source.slice(lineStart, startOffset)
        : text.source.slice(text.lineStart(owner.offset), owner.offset);

    // Junto a `/*` no hay un prefijo que copiar.
    return owner == null || !/^[\s*]*$/u.test(linePrefix)
        ? { linePrefix: text.source.slice(lineStart, startOffset), reindent: null }
        : { linePrefix, reindent: { startOffset: lineStart, endOffset: startOffset, newText: linePrefix } };
}

function rowLines(lines, row) {
    const following = lines.slice(lines.indexOf(row) + 1);
    const end = following.findIndex(line => line.text !== "" && line.indent <= row.indent);

    return [row, ...(end < 0 ? following : following.slice(0, end))];
}

function labelOf(line) {
    return LABEL.exec(line.text)?.[1] ?? null;
}

function isRow(line) {
    return REQUIREMENT_LABELS.get(labelOf(line))?.role === RequirementLabelRole.ROW;
}
