import { getFieldNodes } from "../model/EditableFields.js";

/** Campos que se escriben entre los paréntesis de una llamada o una declaración. */
const LISTS = new Set(["arguments", "parameters"]);

/** Si un campo dice lo mismo que el programa. Los espacios de los extremos no se escriben. */
export function isUnchanged(previous, value) {
    return previous != null && previous.trim() === value.trim();
}

/** Si la instrucción continúa detrás de un campo: con otro que no está vacío o con su paréntesis. */
export function isFollowed(fields, name, values) {
    return "identifier" in values ||
        fields.slice(fields.findIndex(field => field.name === name) + 1).some(field => values[field.name].trim() !== "");
}

/**
 * Escribe los campos que cambiaron y nada más: el resto de la instrucción, con
 * su formato y sus comentarios, queda como estaba.
 *
 * @param {import("./SourceLayout.js").SourceLayout} layout
 * @param {string} figure
 * @param {import("../model/ProgramPaths.js").ProgramStatement} target
 * @param {Record<string, string>} previous lo que dice ahora cada campo
 * @param {Record<string, string>} values
 * @returns {import("./SourceLayout.js").SourceEdit|null} null si no cambió ninguno
 */
export function createFieldsEdit(layout, figure, { statement, part }, previous, values) {
    const fields = getFieldNodes(figure, statement, part);
    const changes = Object.keys(fields)
        .filter(name => !isUnchanged(previous[name], values[name]))
        .map(name => createFieldEdit(layout, fields, name, values[name].trim()));

    if (changes.length === 0) { return null; }

    const [{ startOffset }] = changes;
    let newText = "";
    let written = startOffset;

    // Una sola edición, con lo que hay entre dos campos sin tocar.
    for (const change of changes) {
        newText += layout.source.slice(written, change.startOffset) + change.newText;
        written = change.endOffset;
    }

    return { startOffset, endOffset: written, newText };
}

function createFieldEdit(layout, fields, name, newText) {
    const nodes = fields[name];

    if (nodes.length > 0 && newText !== "") {
        return { ...layout.range(nodes), newText };
    }

    return LISTS.has(name)
        ? { ...layout.parentheses(fields.identifier[0], nodes), newText }
        : { ...rangeOfStep(layout, fields.finalValue, nodes), newText: newText === "" ? "" : ` paso ${newText}` };
}

/** La cláusula `paso` con el espacio que la separa del límite, o el lugar donde iría. */
function rangeOfStep(layout, finalValue, nodes) {
    const { endOffset: limitEnd } = layout.range(finalValue);

    if (nodes.length === 0) {
        return { startOffset: limitEnd, endOffset: limitEnd };
    }

    const { startOffset, endOffset } = layout.range(nodes);
    const keyword = layout.code.slice(limitEnd, startOffset).indexOf("paso");

    return { startOffset: limitEnd + layout.source.slice(limitEnd, limitEnd + keyword).trimEnd().length, endOffset };
}
