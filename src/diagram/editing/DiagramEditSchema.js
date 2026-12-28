// @ts-check
import { freezeDeep } from "../model/DiagramImmutability.js";

export const DIAGRAM_ENTITY_TYPES =
    Object.freeze({
        NODE: "node",
        EDGE: "edge"
    });

export const DIAGRAM_EDITABLE_FIGURES =
    Object.freeze({
        RETURN: "return",
        ASSIGNMENT: "assignment",
        READ: "read",
        WRITE: "write",
        IF: "if",
        WHILE: "while",
        FOR_TO: "for-to",
        FOR_DOWNTO: "for-downto",
        FUNCTION_CALL: "function-call"
    });

export const DIAGRAM_STRUCTURAL_FIGURES =
    Object.freeze({
        FUNCTION_DECLARATION:
            "function-declaration",
        STRUCTURE_DECLARATION:
            "structure-declaration"
    });

export const DIAGRAM_NODE_EDIT_OPERATIONS =
    Object.freeze({
        UPDATE: "update-node",
        DELETE: "delete-node",
        INSERT: "insert-node",
        CREATE_FUNCTION: "create-function",
        CREATE_STRUCTURE: "create-structure"
    });

export const DIAGRAM_DELETE_IMPACTS =
    Object.freeze({
        STATEMENT: "statement",
        BRANCH: "branch",
        CONTROL_BLOCK: "control-block",
        FUNCTION: "function",
        STRUCTURE: "structure"
    });

/**
 * @typedef {Readonly<{name: string, required: boolean, hasLines?: boolean}>} DiagramEditField
 *   `hasLines`: admite varias líneas; los demás son parte de una sola.
 */

/** @type {Readonly<Partial<Record<string, readonly DiagramEditField[]>>>} */
export const DIAGRAM_EDIT_FIELD_SCHEMA =
    freezeDeep({
        [DIAGRAM_EDITABLE_FIGURES.RETURN]: [
            field("expression")
        ],
        [DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT]: [
            field("target"),
            field("expression")
        ],
        [DIAGRAM_EDITABLE_FIGURES.READ]: [
            field("variables")
        ],
        [DIAGRAM_EDITABLE_FIGURES.WRITE]: [
            field("expressions")
        ],
        [DIAGRAM_EDITABLE_FIGURES.IF]: [
            field("condition")
        ],
        [DIAGRAM_EDITABLE_FIGURES.WHILE]: [
            field("condition")
        ],
        // El paso es opcional: vacío significa el 1 implícito de CLRS.
        [DIAGRAM_EDITABLE_FIGURES.FOR_TO]: [
            field("variable"),
            field("initialValue"),
            field("finalValue"),
            field("step", false)
        ],
        [DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO]: [
            field("variable"),
            field("initialValue"),
            field("finalValue"),
            field("step", false)
        ],
        [DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL]: [
            field("identifier"),
            field("arguments", false)
        ],
        [DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION]: [
            field("identifier"),
            field("parameters", false)
        ],
        // `methods`: el nombre de cada función enlazada, terminado en un salto. Una línea vacía
        // es una lista sin función.
        [DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION]: [
            field("identifier"),
            Object.freeze({ ...field("fields"), hasLines: true }),
            Object.freeze({ ...field("methods", false), hasLines: true })
        ]
    });

/** @param {string} figure */
export function getDiagramEditFields(figure) {
    const fields =
        DIAGRAM_EDIT_FIELD_SCHEMA[figure];

    if (!fields) {
        throw new Error(
            `Unsupported diagram figure: ${figure}`
        );
    }

    return fields;
}

/** @param {string} name @returns {DiagramEditField} */
function field(name, required = true) {
    return { name, required };
}
