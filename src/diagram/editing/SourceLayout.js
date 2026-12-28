import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { SourceText } from "../../language/CommentLines.js";
import { findBlockCommentContinuationLines, maskComments } from "../../language/SourceComments.js";
import { getChildBlocks } from "../model/ProgramPaths.js";

/**
 * Las líneas de un programa y las que ocupa cada instrucción, con sus
 * comentarios. Se cuentan desde 1, como en el árbol.
 *
 * Para el lenguaje, la sangría de un comentario no significa nada. Para quien lo
 * escribió, sí: uno con más sangría que un encabezado es de su bloque, y uno
 * pegado encima de una instrucción es de ella.
 *
 * @typedef {{ startOffset: number, endOffset: number, newText: string }} SourceEdit `endOffset` es exclusivo
 */
export class SourceLayout {
    #lines;
    #text;

    /** @param {string} source */
    constructor(source) {
        this.source = source;
        /** El programa con sus comentarios en blanco: las posiciones no cambian. */
        this.code = maskComments(source);
        this.eol = source.includes("\r\n") ? "\r\n" : "\n";
        this.#text = new SourceText(source);
        this.#lines = readLines(source, this.code);
    }

    get lineCount() {
        return this.#lines.length;
    }

    /** Fuera del programa no hay nada escrito. */
    isBlank(number) {
        return this.#lines[number - 1]?.isBlank ?? true;
    }

    /** Los espacios con los que empieza una línea, tal como están escritos. */
    indentation(number) {
        const { start, end } = this.#lines[number - 1];

        return /^[\t ]*/u.exec(this.source.slice(start, end))[0];
    }

    /** El tramo que ocupan unos nodos consecutivos del árbol. */
    range(nodes) {
        const { location: first } = nodes[0], { location: last } = nodes.at(-1);

        return {
            startOffset: this.#text.offsetAt({ line: first.startLine, column: first.startColumn }),
            endOffset: this.#text.offsetAt({ line: last.endLine, column: last.endColumn + 1 })
        };
    }

    /** Lo que hay entre los paréntesis de una llamada o de una declaración. */
    parentheses(identifier, items) {
        const open = this.code.indexOf("(", this.range([identifier]).endOffset);

        return {
            startOffset: open + 1,
            endOffset: this.code.indexOf(")", items.length === 0 ? open : this.range(items).endOffset)
        };
    }

    startLine(statement) {
        return (statement.identifier?.location ?? statement.location).startLine;
    }

    /** Última línea de una instrucción, con el comentario que empiece en ella. */
    ownEndLine(statement) {
        return this.#commentEnd(this.#lastCodeLine(statement));
    }

    /** Donde se marca que una función no tiene instrucciones: debajo de su encabezado y del comentario de éste. */
    markerLine({ identifier, parameters }) {
        const { endOffset } = this.parentheses(identifier, parameters ?? []);

        return this.#commentEnd(this.#text.locate(endOffset, endOffset + 1).startLine) + 1;
    }

    /** Última línea de una instrucción y de los comentarios que la siguen con más sangría que ella. */
    endLine(statement) {
        return this.#blockEnd(this.startLine(statement), this.ownEndLine(statement));
    }

    /** Lo mismo para una rama, desde la línea de su `sino`. */
    branchEndLine(headerLine, statements) {
        return this.#blockEnd(headerLine, this.ownEndLine(statements.at(-1)));
    }

    /** La primera de las líneas de comentario pegadas encima de otra, o ella misma. */
    commentLine(number) {
        let first = number;

        while (this.#lines[first - 2]?.isComment) { first -= 1; }
        // Lo que sigue a un comentario abierto junto a una instrucción es de ella.
        while (first < number && this.#lines[first - 1].continues) { first += 1; }

        return first;
    }

    /** @returns {SourceEdit} */
    insertAfter(number, lines) {
        const { end } = this.#lines[number - 1];

        return { startOffset: end, endOffset: end, newText: lines.map(line => this.eol + line).join("") };
    }

    /** @returns {SourceEdit} */
    insertBefore(number, lines) {
        const { start } = this.#lines[number - 1];

        return { startOffset: start, endOffset: start, newText: lines.map(line => line + this.eol).join("") };
    }

    /** Al final del programa, separado de lo que haya. @returns {SourceEdit} */
    append(lines) {
        const last = this.#lines.findLastIndex(({ isBlank }) => !isBlank) + 1;

        return last === 0 ? this.insertBefore(1, lines) : this.insertAfter(last, ["", ...lines]);
    }

    /** @returns {SourceEdit} */
    replace(first, last, lines) {
        return {
            startOffset: this.#lines[first - 1].start, endOffset: this.#lines[last - 1].end, newText: lines.join(this.eol)
        };
    }

    /** @returns {SourceEdit} */
    remove(first, last) {
        return { startOffset: this.#lines[first - 1].start, endOffset: this.#lines[last - 1].next, newText: "" };
    }

    /** El texto de unas líneas, sin el último salto. */
    slice(first, last) {
        return this.source.slice(this.#lines[first - 1].start, this.#lines[last - 1].end);
    }

    /** El árbol da por terminado un bloque donde empieza lo que lo sigue: vale su última instrucción. */
    #lastCodeLine(statement) {
        const inner = getChildBlocks(statement).flatMap(([, block]) => block?.statements ?? []).at(-1);

        if (inner != null) { return this.#lastCodeLine(inner); }

        return statement.type === NodeTypes.FUNCTION_DECLARATION ? this.markerLine(statement) : statement.location.endLine;
    }

    #commentEnd(number) {
        let end = number;

        while (this.#lines[end]?.continues) { end += 1; }

        return end;
    }

    #blockEnd(headerLine, lastLine) {
        const width = this.#width(headerLine);
        let end = lastLine;

        for (let number = end + 1; number <= this.#lines.length; number += 1) {
            const { isBlank, isComment } = this.#lines[number - 1];

            if (isBlank) { continue; }
            if (!isComment || this.#width(number) <= width) { break; }
            end = this.#commentEnd(number);
            number = end;
        }

        return end;
    }

    /** Las columnas de una sangría, con los tabuladores del lenguaje. */
    #width(number) {
        return this.#text.widthBefore(this.#lines[number - 1].start + this.indentation(number).length);
    }
}

/** @param {string} source @param {SourceEdit} edit */
export function applyEdit(source, { startOffset, endOffset, newText }) {
    return source.slice(0, startOffset) + newText + source.slice(endOffset);
}

/**
 * Varias ediciones de un mismo texto, separadas y de la última a la primera.
 *
 * @param {string} source
 * @param {readonly SourceEdit[]} edits
 */
export const applyEdits = (source, edits) => edits.reduce(applyEdit, source);

function readLines(source, code) {
    const continued = findBlockCommentContinuationLines(source);
    const lines = [];

    for (let start = 0, number = 1; start <= source.length; number += 1) {
        const newline = source.indexOf("\n", start);
        const next = newline < 0 ? source.length : newline + 1;
        const end = newline < 0 ? next : newline - (source[newline - 1] === "\r" && newline > start ? 1 : 0);
        const continues = continued.has(number);
        const hasCode = code.slice(start, end).trim() !== "";
        const isBlank = !continues && source.slice(start, end).trim() === "";

        lines.push({ start, end, next, continues, isBlank, isComment: !hasCode && !isBlank });
        if (newline < 0) { break; }
        start = next;
    }

    return lines;
}
