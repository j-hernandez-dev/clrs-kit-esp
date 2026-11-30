import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { DIAGRAM_NODE_EDIT_OPERATIONS } from "./DiagramEditSchema.js";
import { createFunctionEdit, createInsertEdit } from "./DiagramInsertionEdits.js";
import { createUpdateEdit, createDeleteEdit } from "./DiagramReplacementEdits.js";

export function createSourceEdit(
    sourceCode,
    lines,
    target,
    intent
) {
    if (
        intent.operation ===
            DIAGRAM_NODE_EDIT_OPERATIONS
                .CREATE_FUNCTION
    ) {
        return createFunctionEdit(
            sourceCode,
            lines,
            target,
            intent
        );
    }

    if (
        intent.operation ===
            DIAGRAM_NODE_EDIT_OPERATIONS.INSERT
    ) {
        return createInsertEdit(
            sourceCode,
            lines,
            target,
            intent
        );
    }

    const lineIndex =
        target.localLocation.startLine - 1;
    const line = lines[lineIndex];

    if (!line) {
        throw DiagramEditingError
            .entityNotFound(target.location);
    }

    return intent.operation ===
        DIAGRAM_NODE_EDIT_OPERATIONS.UPDATE
        ? createUpdateEdit(
            sourceCode,
            lines,
            lineIndex,
            target,
            intent
        )
        : createDeleteEdit(
            sourceCode,
            lines,
            lineIndex,
            target
        );
}
