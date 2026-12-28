import {
    DIAGRAM_NODE_EDIT_OPERATIONS,
    DIAGRAM_STRUCTURAL_FIGURES,
    freezeDeep
} from "../../../src/api/shared/visualization.js";
import { getDiagramNodeFigureDefinition } from "./DiagramNodeEditorModel.js";

/**
 * Lo que se crea desde la barra y no en una flecha: una función o una estructura. `identityId`
 * dice de qué formulario es la respuesta del Host.
 */
export const DIAGRAM_DECLARATIONS = freezeDeep({
    [DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION]: {
        identityId: "document:functions",
        operation: DIAGRAM_NODE_EDIT_OPERATIONS.CREATE_FUNCTION,
        title: "Subproceso · función",
        action: "Crear subproceso",
        pending: "Creando subproceso…",
        fields: [
            {
                name: "identifier",
                label: "Identificador",
                required: true,
                placeholder: "Funcion"
            },
            {
                name: "parameters",
                label: "Parámetros",
                required: false,
                placeholder: "parametro, limite"
            }
        ]
    },
    [DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION]: {
        identityId: "document:structures",
        operation: DIAGRAM_NODE_EDIT_OPERATIONS.CREATE_STRUCTURE,
        action: "Crear tipo de dato",
        pending: "Creando tipo de dato…",
        // El mismo formulario que al editarla.
        ...getDiagramNodeFigureDefinition(DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION)
    }
});

export function createDiagramDeclarationDraft(figure = DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION) {
    const { identityId, fields } = DIAGRAM_DECLARATIONS[figure];

    return freezeDeep({
        schemaVersion: 1,
        identityId,
        figure,
        fields,
        values: Object.fromEntries(fields.map(({ name }) => [name, ""]))
    });
}

export function updateDiagramDeclarationDraft(draft, fieldName, value) {
    if (!draft?.fields?.some(({ name }) => name === fieldName)) {
        throw new Error(`Unknown declaration field: ${fieldName}`);
    }

    return freezeDeep({ ...draft, values: { ...draft.values, [fieldName]: String(value ?? "") } });
}

export function validateDiagramDeclarationDraft(draft) {
    const missingFields = (draft?.fields ?? [])
        .filter(({ name, required }) => required && String(draft.values?.[name] ?? "").trim() === "")
        .map(({ name }) => name);

    return Object.freeze({ valid: missingFields.length === 0, missingFields: Object.freeze(missingFields) });
}

export function createDiagramDeclarationIntent(draft) {
    if (!validateDiagramDeclarationDraft(draft).valid) {
        throw new Error("The declaration draft is incomplete.");
    }

    return freezeDeep({
        schemaVersion: 1,
        operation: DIAGRAM_DECLARATIONS[draft.figure].operation,
        identityId: draft.identityId,
        figure: draft.figure,
        values: { ...draft.values }
    });
}
