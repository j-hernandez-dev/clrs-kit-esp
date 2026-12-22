import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { scanIncludeHeader } from "../../language/linking/IncludeHeader.js";
import { includeAdditionEdit, includeRemovalEdit } from "../../language/linking/IncludeHeaderEdits.js";
import { applyEdit } from "./DiagramTextLayout.js";

/** Operaciones sobre la cabecera; no pertenecen a ninguna figura. */
export const DIAGRAM_INCLUDE_OPERATIONS = Object.freeze({
    ADD: "include-add",
    REMOVE: "include-remove"
});

/**
 * Agrega una inclusión a la cabecera (ver `includeAdditionEdit`).
 *
 * @param {{ sourceCode: string, path: string, documentVersion: number }} request
 */
export function planIncludeAddition({ sourceCode, path, documentVersion }) {
    return createPlan({
        operation: DIAGRAM_INCLUDE_OPERATIONS.ADD,
        sourceCode,
        documentVersion,
        edit: includeAdditionEdit(sourceCode, path),
        expected: [...scanIncludeHeader(sourceCode).map(include => include.path), path]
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
        edit: includeRemovalEdit(sourceCode, include, header.length === 1),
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
