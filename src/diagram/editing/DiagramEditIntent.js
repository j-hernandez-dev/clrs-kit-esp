import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { findCommentRanges } from "../../language/SourceComments.js";
import { DIAGRAM_EDITABLE_FIGURES, DIAGRAM_NODE_EDIT_OPERATIONS, DIAGRAM_STRUCTURAL_FIGURES, getDiagramEditFields } from "./DiagramEditSchema.js";
import { isFollowed, isUnchanged } from "./DiagramFieldEdits.js";

const { UPDATE, DELETE, INSERT, CREATE_FUNCTION, CREATE_STRUCTURE } = DIAGRAM_NODE_EDIT_OPERATIONS;
const OPERATIONS = new Set(Object.values(DIAGRAM_NODE_EDIT_OPERATIONS));
const MAX_FIELD_LENGTH = 4096;
const NODE_ID = /^N\d+$/u;
const EDGE_ID = /^E\d+$/u;

export function validateVersion({ expectedDocumentVersion, documentVersion }) {
    if (!Number.isInteger(expectedDocumentVersion) || !Number.isInteger(documentVersion)) {
        throw DiagramEditingError.invalidIntent("La versión del documento es obligatoria.");
    }

    if (expectedDocumentVersion !== documentVersion) {
        throw DiagramEditingError.staleDocument();
    }
}

export function validateIntent(intent) {
    if (intent == null || typeof intent !== "object" || intent.schemaVersion !== 1 ||
        typeof intent.identityId !== "string" || intent.identityId === "" ||
        typeof intent.figure !== "string" || !OPERATIONS.has(intent.operation) || !pointsToTarget(intent)) {
        throw DiagramEditingError.invalidIntent();
    }

    return intent;
}

/** Cada operación señala su destino a su manera. */
function pointsToTarget({ operation, identityId, figure, nodeId = "", edgeId = "", insertion, materialization }) {
    switch (operation) {
        case CREATE_FUNCTION:
            return identityId === "document:functions" && figure === DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION;
        case CREATE_STRUCTURE:
            return identityId === "document:structures" && figure === DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION;
        case INSERT:
            return insertion != null && ((EDGE_ID.test(edgeId) && identityId === `edge:${edgeId}`) ||
                (materialization === "implicit-return" && figure === DIAGRAM_EDITABLE_FIGURES.RETURN &&
                    NODE_ID.test(nodeId) && identityId.startsWith("node:")));
        case UPDATE:
        case DELETE:
            return NODE_ID.test(nodeId);
        default:
            return false;
    }
}

/**
 * Los campos de una figura. Uno que no cambió no se escribe, así que puede ser
 * tan largo como el que ya tiene el programa.
 *
 * @param {string} figure
 * @param {unknown} values
 * @param {{ previous?: Record<string, string>, location?: any }} [current]
 */
export function validateValues(figure, values, { previous = {}, location = null } = {}) {
    if (values == null || typeof values !== "object" || Array.isArray(values)) {
        throw DiagramEditingError.invalidIntent("La actualización requiere valores.");
    }

    const fields = getDiagramEditFields(figure);
    const names = Object.keys(values);

    if (names.length !== fields.length || fields.some(({ name }) => typeof values[name] !== "string")) {
        throw DiagramEditingError.invalidIntent("Los campos no corresponden con la figura.");
    }

    for (const { name, required, hasLines = false } of fields) {
        const value = values[name];

        if (isUnchanged(previous[name], value)) { continue; }
        if (required && value.trim() === "") { throw DiagramEditingError.invalidValue(name, "empty", location); }

        for (const line of hasLines ? value.split("\n") : [value]) {
            if (/[\0\r\n]/u.test(line)) { throw DiagramEditingError.invalidValue(name, "lines", location); }
            if (line.length > MAX_FIELD_LENGTH) { throw DiagramEditingError.invalidValue(name, "length", location); }
            // Un campo con varias líneas no tiene nada detrás de cada una.
            if (hidesNextCode(line, !hasLines && isFollowed(fields, name, values))) { throw DiagramEditingError.invalidValue(name, "comment", location); }
        }
    }
}

/** Si un campo termina en un comentario que seguiría con lo que va detrás: el resto de la línea o las siguientes. */
function hidesNextCode(value, isFollowedInLine) {
    const comment = findCommentRanges(value).at(-1);

    return comment?.endOffset === value.length && (comment.kind === "line" ? isFollowedInLine : !comment.terminated);
}
