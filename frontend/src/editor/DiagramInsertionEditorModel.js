import {
    DIAGRAM_EDITABLE_FIGURES,
    DIAGRAM_ENTITY_TYPES,
    getDiagramIdentity
} from "../../../src/api/shared/visualization.js";
import {
    DIAGRAM_NODE_EDIT_OPERATIONS
} from "../../../src/api/shared/visualization.js";
import {
    getDiagramNodeFigureDefinition
} from "./DiagramNodeEditorModel.js";

export const DIAGRAM_INSERTION_FIGURES =
    deepFreeze([
        choice(
            DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT,
            "Proceso",
            "Asignación",
            "figure-assignment"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.READ,
            "Entrada",
            "Leer datos",
            "figure-read"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.WRITE,
            "Salida",
            "Escribir datos",
            "figure-write"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.IF,
            "Decisión",
            "Condición si",
            "figure-decision"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.WHILE,
            "Bucle",
            "Mientras",
            "figure-while"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.FOR_TO,
            "Preparación",
            "Para ascendente",
            "figure-for-up"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO,
            "Preparación",
            "Para descendente",
            "figure-for-down"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL,
            "Subproceso",
            "Llamada",
            "figure-call"
        ),
        choice(
            DIAGRAM_EDITABLE_FIGURES.RETURN,
            "Terminal",
            "Retorno",
            "figure-return"
        )
    ]);

export function getDiagramInsertionFigures(
    edge
) {
    const identity = requireEditableEdge(edge);
    const insideFunction = String(
        identity.insertion?.scopeId ?? ""
    ).startsWith("function_");

    return Object.freeze(
        DIAGRAM_INSERTION_FIGURES.filter(
            item =>
                insideFunction ||
                item.figure !==
                    DIAGRAM_EDITABLE_FIGURES.RETURN
        )
    );
}

export function createDiagramInsertionDraft(
    edge,
    figure = DIAGRAM_EDITABLE_FIGURES
        .ASSIGNMENT
) {
    const identity = requireEditableEdge(edge);
    const choices =
        getDiagramInsertionFigures(edge);
    const selected = choices.find(
        item => item.figure === figure
    ) ?? choices[0];
    return deepFreeze({
        schemaVersion: 1,
        identityId: identity.id,
        edgeId: identity.modelId,
        relation: identity.relation,
        insertion: identity.insertion,
        choices,
        figure: selected.figure,
        ...describeFields(selected.figure)
    });
}

export function selectDiagramInsertionFigure(
    draft,
    figure
) {
    if (
        !draft?.choices?.some(
            item => item.figure === figure
        )
    ) {
        throw new Error(
            `Unsupported insertion figure: ${figure}`
        );
    }

    return deepFreeze({
        ...draft,
        figure,
        ...describeFields(figure)
    });
}

export function updateDiagramInsertionDraft(
    draft,
    fieldName,
    value
) {
    if (
        !draft?.fields?.some(
            field => field.name === fieldName
        )
    ) {
        throw new Error(
            `Unknown diagram insertion field: ${fieldName}`
        );
    }

    return deepFreeze({
        ...draft,
        values: {
            ...draft.values,
            [fieldName]: String(value ?? "")
        }
    });
}

export function validateDiagramInsertionDraft(
    draft
) {
    const missingFields = (draft?.fields ?? [])
        .filter(field =>
            field.required === true &&
            String(
                draft.values?.[field.name] ?? ""
            ).trim() === ""
        )
        .map(field => field.name);

    return Object.freeze({
        valid:
            Boolean(draft?.figure) &&
            missingFields.length === 0,
        missingFields:
            Object.freeze(missingFields)
    });
}

export function createDiagramInsertionIntent(
    draft
) {
    const validation =
        validateDiagramInsertionDraft(draft);

    if (!validation.valid) {
        throw new Error(
            "The diagram insertion draft is incomplete."
        );
    }

    return deepFreeze({
        schemaVersion: 1,
        operation:
            DIAGRAM_NODE_EDIT_OPERATIONS.INSERT,
        identityId: draft.identityId,
        edgeId: draft.edgeId,
        relation: draft.relation,
        insertion: draft.insertion,
        figure: draft.figure,
        values: { ...draft.values }
    });
}

function requireEditableEdge(edge) {
    const identity = getDiagramIdentity(edge);

    if (
        identity?.entityType !==
            DIAGRAM_ENTITY_TYPES.EDGE ||
        identity.editable !== true ||
        !identity.insertion
    ) {
        throw new Error(
            "An editable diagram edge is required."
        );
    }

    return identity;
}

/** Los campos empiezan vacíos; lo que se espera en cada uno lo muestra su ejemplo. */
function describeFields(figure) {
    const { title, fields } = getDiagramNodeFigureDefinition(figure);
    // Un retorno sin expresión sólo tiene sentido al editar uno: lo elimina.
    const inserted = figure === DIAGRAM_EDITABLE_FIGURES.RETURN
        ? fields.map(field => ({ ...field, required: true }))
        : fields;

    return {
        title,
        fields: inserted,
        values: Object.fromEntries(inserted.map(({ name }) => [name, ""]))
    };
}

function choice(
    figure,
    category,
    label,
    icon
) {
    return {
        figure,
        category,
        label,
        icon
    };
}

function deepFreeze(value) {
    if (
        value == null ||
        typeof value !== "object" ||
        Object.isFrozen(value)
    ) {
        return value;
    }

    for (const item of Object.values(value)) {
        deepFreeze(item);
    }

    return Object.freeze(value);
}
