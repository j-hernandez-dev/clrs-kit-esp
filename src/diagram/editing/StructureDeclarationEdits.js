import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { maskComments } from "../../language/SourceComments.js";

/**
 * Lo que se escribe al crear, cambiar o quitar una estructura. Sus métodos los cambia
 * `MethodLinking`.
 *
 * @typedef {import("./SourceLayout.js").SourceEdit} SourceEdit
 * @typedef {{ text: string, name: string, valueType: string }} FieldLine
 */

const FIELD = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)$/u;

/**
 * Los campos que se escribieron, uno por línea. Las líneas vacías no cuentan.
 *
 * @param {string} value
 * @returns {FieldLine[]}
 */
export function readFieldLines(value, location = null) {
    const lines = value.split("\n").map(line => line.trim()).filter(line => line !== "").map(text => {
        const [, name, valueType] = FIELD.exec(maskComments(text).trim()) ?? [];

        if (name === undefined) { throw DiagramEditingError.invalidField(text, location); }

        return { text, name, valueType };
    });
    const repeated = lines.find(({ name }, index) => lines.findIndex(other => other.name === name) < index);

    if (repeated !== undefined) { throw DiagramEditingError.repeatedField(repeated.name, location); }

    return lines;
}

/**
 * Las líneas de una estructura, y las que la separan de lo que sigue. Los comentarios que tenga
 * encima se conservan.
 *
 * @param {import("./SourceLayout.js").SourceLayout} layout
 * @param {any} declaration
 * @returns {SourceEdit}
 */
export function removeStructure(layout, declaration) {
    let end = layout.endLine(declaration);

    while (end < layout.lineCount && layout.isBlank(end + 1)) { end += 1; }

    return layout.remove(layout.startLine(declaration), end);
}

/**
 * Una estructura nueva va después de las inclusiones y de las que ya haya al principio, antes
 * de la primera instrucción o función.
 *
 * @param {import("./SourceLayout.js").SourceLayout} layout
 * @param {{ includes?: readonly any[], structures?: readonly any[], statements: readonly any[] }} ast
 * @param {{ name: string, fields: FieldLine[] }} structure
 * @param {{ unit: string, firstLine: (statement: any) => number }} style
 * `unit`: lo que añade un nivel de sangría. `firstLine`: dónde empieza una instrucción, con sus comentarios.
 * @returns {SourceEdit}
 */
export function createStructure(layout, { includes = [], structures = [], statements }, { name, fields }, { unit, firstLine }) {
    const lines = [name, ...fields.map(({ text }) => unit + text)];
    const [first] = statements;
    const isBefore = structure => first === undefined || structure.location.startLine < first.location.startLine;
    const previous = structures.findLast(isBefore) ?? includes.at(-1);

    if (previous !== undefined) {
        const line = layout.endLine(previous);

        return layout.insertAfter(line, ["", ...lines, ...(line === layout.lineCount || layout.isBlank(line + 1) ? [] : [""])]);
    }

    return first === undefined ? layout.append(lines) : layout.insertBefore(firstLine(first), [...lines, ""]);
}

/**
 * Los cambios de una estructura: su nombre y los campos distintos. Un campo que sigue igual conserva
 * su línea, con su comentario; uno que cambia, también el comentario.
 *
 * @param {import("./SourceLayout.js").SourceLayout} layout
 * @param {any} declaration
 * @param {{ name: string, fields: FieldLine[] }} structure
 * @returns {SourceEdit[]}
 */
export function updateStructure(layout, { identifier, fields }, { name, fields: next }) {
    const edits = name === identifier.name ? [] : [{ ...layout.range([identifier]), newText: name }];
    const same = (field, line) => field.field.name === line.name && field.valueType.name === line.valueType && line.text === maskComments(line.text);
    const indentation = layout.indentation(layout.startLine(fields[0]));
    // El último campo que se conserva o se cambia: detrás de él van los nuevos.
    let anchor = layout.ownEndLine(identifier);

    for (const { removed, added } of diff(fields, next, same)) {
        for (let index = 0; index < Math.max(removed.length, added.length); index += 1) {
            const field = removed[index];
            const line = added[index];

            if (field !== undefined && line !== undefined) {
                if (!same(field, line)) { edits.push({ ...layout.range([field]), newText: line.text }); }
                anchor = layout.endLine(field);
            } else if (field !== undefined) {
                edits.push(layout.remove(layout.startLine(field), layout.ownEndLine(field)));
            } else {
                edits.push(layout.insertAfter(anchor, [indentation + line.text]));
            }
        }
    }

    return edits;
}

/** Los tramos de dos listas, en orden: los que coinciden, con una de cada, y los que no. */
function diff(before, after, same) {
    const lengths = Array.from({ length: before.length + 1 }, () => new Array(after.length + 1).fill(0));

    for (let left = before.length - 1; left >= 0; left -= 1) {
        for (let right = after.length - 1; right >= 0; right -= 1) {
            lengths[left][right] = same(before[left], after[right])
                ? lengths[left + 1][right + 1] + 1
                : Math.max(lengths[left + 1][right], lengths[left][right + 1]);
        }
    }

    const parts = [];
    let part = { removed: [], added: [] };
    let [left, right] = [0, 0];
    const close = () => {
        if (part.removed.length + part.added.length > 0) { parts.push(part); }
        part = { removed: [], added: [] };
    };

    while (left < before.length || right < after.length) {
        if (left < before.length && right < after.length && same(before[left], after[right])) {
            close();
            parts.push({ removed: [before[left++]], added: [after[right++]] });
        } else if (right >= after.length || (left < before.length && lengths[left + 1][right] >= lengths[left][right + 1])) {
            part.removed.push(before[left++]);
        } else {
            part.added.push(after[right++]);
        }
    }
    close();

    return parts;
}
