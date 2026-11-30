import { DiagramEditingError } from "../../errors/DiagramEditingError.js";
import { DIAGRAM_EDITABLE_FIGURES, DIAGRAM_NODE_EDIT_OPERATIONS, DIAGRAM_STRUCTURAL_FIGURES, getDiagramEditFields } from "./DiagramEditSchema.js";

const MAX_FIELD_LENGTH = 4096;
const MAX_TOTAL_LENGTH = 8192;

export function validateVersion(request) {
    if (
        !Number.isInteger(
            request.expectedDocumentVersion
        ) ||
        !Number.isInteger(
            request.documentVersion
        )
    ) {
        throw DiagramEditingError
            .invalidIntent(
                "La versión del documento es obligatoria."
            );
    }

    if (
        request.expectedDocumentVersion !==
        request.documentVersion
    ) {
        throw DiagramEditingError
            .staleDocument();
    }
}

export function validateIntent(intent) {
    if (
        intent == null ||
        typeof intent !== "object" ||
        intent.schemaVersion !== 1 ||
        typeof intent.identityId !== "string" ||
        intent.identityId === "" ||
        typeof intent.figure !== "string" ||
        !Object.values(
            DIAGRAM_NODE_EDIT_OPERATIONS
        ).includes(intent.operation)
    ) {
        throw DiagramEditingError
            .invalidIntent();
    }

    const inserting = intent.operation ===
        DIAGRAM_NODE_EDIT_OPERATIONS.INSERT;
    const insertingFromEdge =
        inserting &&
        /^E\d+$/u.test(intent.edgeId ?? "") &&
        intent.identityId ===
            `edge:${intent.edgeId}`;
    const materializingImplicitReturn =
        inserting &&
        intent.materialization ===
            "implicit-return" &&
        intent.figure ===
            DIAGRAM_EDITABLE_FIGURES.RETURN &&
        /^N\d+$/u.test(intent.nodeId ?? "") &&
        intent.identityId.startsWith("node:");
    const creatingFunction =
        intent.operation ===
            DIAGRAM_NODE_EDIT_OPERATIONS
                .CREATE_FUNCTION;

    if (
        (
            inserting &&
            (
                (
                    !insertingFromEdge &&
                    !materializingImplicitReturn
                ) ||
                intent.insertion == null
            )
        ) ||
        (
            creatingFunction &&
            (
                intent.identityId !==
                    "document:functions" ||
                intent.figure !==
                    DIAGRAM_STRUCTURAL_FIGURES
                        .FUNCTION_DECLARATION
            )
        ) ||
        (
            !inserting &&
            !creatingFunction &&
            !/^N\d+$/u.test(
                intent.nodeId ?? ""
            )
        )
    ) {
        throw DiagramEditingError
            .invalidIntent();
    }

    return intent;
}

export function validateValues(
    figure,
    values,
    location
) {
    if (
        values == null ||
        typeof values !== "object" ||
        Array.isArray(values)
    ) {
        throw DiagramEditingError
            .invalidIntent(
                "La actualización requiere valores."
            );
    }

    const fields = getDiagramEditFields(
        figure
    );
    const expectedNames = fields.map(
        field => field.name
    );
    const receivedNames = Object.keys(values);

    if (
        receivedNames.length !==
            expectedNames.length ||
        receivedNames.some(name =>
            !expectedNames.includes(name)
        )
    ) {
        throw DiagramEditingError
            .invalidIntent(
                "Los campos no corresponden con la figura."
            );
    }

    let totalLength = 0;

    for (const field of fields) {
        const value = values[field.name];

        if (
            typeof value !== "string" ||
            (field.required &&
                value.trim() === "") ||
            value.length > MAX_FIELD_LENGTH ||
            /[\0\r\n]/u.test(value)
        ) {
            throw DiagramEditingError
                .invalidValue(
                    field.name,
                    location
                );
        }

        totalLength += value.length;
    }

    if (totalLength > MAX_TOTAL_LENGTH) {
        throw DiagramEditingError
            .invalidIntent(
                "La edición excede el tamaño permitido."
            );
    }
}
