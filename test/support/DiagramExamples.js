import {
    createDiagramDeclarationDraft, createDiagramDeclarationIntent, updateDiagramDeclarationDraft
} from "../../frontend/src/editor/DiagramDeclarationEditorModel.js";
import { createDiagramInsertionIntent, updateDiagramInsertionDraft } from "../../frontend/src/editor/DiagramInsertionEditorModel.js";

/** Datos válidos para cada figura: en los formularios empiezan vacíos. */
export const DIAGRAM_EXAMPLES = Object.freeze({
    return: { expression: "resultado" },
    assignment: { target: "resultado", expression: "valor" },
    read: { variables: "dato" },
    write: { expressions: "resultado" },
    if: { condition: "valor == esperado" },
    while: { condition: "indice < limite" },
    "for-to": { variable: "i", initialValue: "0", finalValue: "n - 1" },
    "for-downto": { variable: "i", initialValue: "fin", finalValue: "inicio" },
    "function-call": { identifier: "Procesar", arguments: "dato" }
});

const fill = (draft, examples, update) => Object.entries(examples).reduce((current, [name, value]) =>
    current.values[name] === "" ? update(current, name, value) : current, draft);

/** La petición de insertar una figura, con ejemplos en lo que no se escribió. */
export function createExampleInsertionIntent(draft) {
    return createDiagramInsertionIntent(fill(draft, DIAGRAM_EXAMPLES[draft.figure], updateDiagramInsertionDraft));
}

/** Lo mismo para crear una función. */
export function createExampleFunctionIntent(draft = createDiagramDeclarationDraft()) {
    return createDiagramDeclarationIntent(fill(draft, { identifier: "Funcion", parameters: "parametro" }, updateDiagramDeclarationDraft));
}
