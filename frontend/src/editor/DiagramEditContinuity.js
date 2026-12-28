import {
    DIAGRAM_ENTITY_TYPES, DIAGRAM_NODE_EDIT_OPERATIONS, findDiagramEntityByIdentity, getDiagramEdges, getDiagramNodes
} from "../../../src/api/shared/visualization.js";
import { selectDiagramInsertionFigure } from "./DiagramInsertionEditorModel.js";

/**
 * Qué ocurre con la selección, el borrador y el foco cuando cambia el modelo.
 *
 * Una identidad describe una posición de una revisión: al insertar una línea,
 * "statement:3" pasa a ser otra instrucción. Un formulario abierto debe seguir
 * a su figura o cerrarse, nunca quedar apuntando a la que ocupó su lugar.
 */

function describeNode(node) {
    const { figure, role, editor, editable } = node?.identity ?? {};
    return JSON.stringify([node?.type, node?.label, figure, role, editor, editable]);
}

function describeEntities(model, entityType) {
    const nodes = getDiagramNodes(model);
    if (entityType === DIAGRAM_ENTITY_TYPES.NODE) {
        return nodes.map(node => ({ id: node.identity?.id, content: describeNode(node) }));
    }
    const byId = new Map(nodes.map(node => [node.id, describeNode(node)]));
    return getDiagramEdges(model).map(({ identity, source, target }) => ({
        id: identity?.id,
        content: JSON.stringify([identity?.relation, identity?.insertion?.branch, identity?.insertion?.position,
            byId.get(source), byId.get(target)])
    }));
}

/**
 * Identidad, en el modelo nuevo, de la misma figura o conexión; o null si
 * cambió o desapareció.
 */
export function followDiagramEntity(previousModel, nextModel, identityId) {
    const entity = findDiagramEntityByIdentity(previousModel, identityId);
    return entity ? createDiagramFollower(previousModel, nextModel, entity.identity.entityType)(identityId) : null;
}

/**
 * Como followDiagramEntity, para seguir muchas figuras con un solo recorrido. Un
 * cambio suele ser contiguo: lo que hay antes y después se conserva en orden,
 * aunque existan instrucciones idénticas.
 */
export function createDiagramFollower(previousModel, nextModel, entityType = DIAGRAM_ENTITY_TYPES.NODE) {
    if (previousModel === nextModel) { return identityId => identityId; }
    const before = describeEntities(previousModel, entityType);
    const after = describeEntities(nextModel, entityType);
    const positions = new Map(before.map((item, i) => [item.id, i]));
    const same = (i, j) => before[i]?.content !== undefined && before[i].content === after[j]?.content;

    let prefix = 0;
    while (same(prefix, prefix)) { prefix++; }
    const shift = after.length - before.length;
    let suffix = before.length;
    while (suffix > prefix && suffix + shift > prefix && same(suffix - 1, suffix - 1 + shift)) { suffix--; }

    return identityId => {
        const index = positions.get(identityId);
        if (index === undefined) { return null; }
        if (index < prefix) { return after[index].id ?? null; }
        if (index >= suffix) { return after[index + shift].id ?? null; }
        // Dos cambios separados: seguirla sólo si es inconfundible en ambos.
        const { content } = before[index];
        const matches = after.filter(item => item.content === content);
        return matches.length === 1 && before.filter(item => item.content === content).length === 1
            ? matches[0].id ?? null : null;
    };
}

const sameValues = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Conserva lo escrito si la instrucción de origen es la misma. */
export function rebaseNodeDraft(current, base, next) {
    return current.figure === next.figure && sameValues(base.values, next.values)
        ? Object.freeze({ ...next, values: current.values })
        : next;
}

/** Conserva la figura elegida y sus datos si el nuevo destino la admite. */
export function rebaseInsertionDraft(current, next) {
    return next.choices.some(choice => choice.figure === current.figure)
        ? Object.freeze({ ...selectDiagramInsertionFigure(next, current.figure), values: current.values })
        : next;
}

/**
 * Figura que recibe el foco tras una edición aceptada: la editada, la nueva o,
 * al eliminar, la que ocupa su lugar. `before` es la identidad de origen.
 */
export function findEditFocus(model, intent, before = null) {
    const { UPDATE, INSERT, DELETE, CREATE_FUNCTION, CREATE_STRUCTURE } = DIAGRAM_NODE_EDIT_OPERATIONS;
    const nodes = getDiagramNodes(model).filter(node => node.identity?.editable);
    const at = (containerId, index) => nodes.find(({ identity }) =>
        identity.containerId === containerId && identity.statementIndex === index)?.identity.id;
    const declaration = name => nodes.find(({ identity }) =>
        identity.id === `node:function_${String(name).trim()}/declaration`)?.identity.id;

    switch (intent?.operation) {
        case CREATE_FUNCTION: return declaration(intent.values.identifier) ?? null;
        case CREATE_STRUCTURE: return nodes.find(({ identity }) =>
            identity.figure === intent.figure && identity.editor.identifier === intent.values.identifier.trim())?.identity.id ?? null;
        case UPDATE:
            return (intent.values?.identifier && before?.id.endsWith("/declaration")
                ? declaration(intent.values.identifier) : null) ??
                nodes.find(({ identity }) => identity.id === intent.identityId)?.identity.id ?? null;
        case INSERT: return at(intent.insertion.containerId, intent.insertion.index) ?? null;
        case DELETE: {
            if (!before) { return null; }
            const { containerId, statementIndex, scopeId } = before;
            return at(containerId, statementIndex) ?? at(containerId, statementIndex - 1) ??
                nodes.find(({ identity }) => identity.scopeId === scopeId)?.identity.id ??
                nodes[0]?.identity.id ?? null;
        }
        default: return null;
    }
}
