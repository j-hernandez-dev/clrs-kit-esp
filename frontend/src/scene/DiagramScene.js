import { DEFAULT_DIRECTION, DIRECTIONS } from "../config/Directions.js";
import { CONNECTION_STYLES, DEFAULT_CONNECTION_STYLE } from "../config/ConnectionStyles.js";

const DIAGRAM_SCENE_VERSION = 1;

// El tipo semántico sigue distinguiendo, por ejemplo, lectura de escritura.
// La forma no depende del texto, del tema ni de los delimitadores de un motor.
export const NODE_SHAPES = Object.freeze({
    merge: "circle",
    process: "rect",
    call: "subroutine",
    start: "terminal",
    return: "terminal",
    decision: "diamond",
    preparation: "hexagon",
    read: "parallelogram",
    write: "parallelogram",
    structure: "compartments"
});

function check(condition, message) {
    if (!condition) { throw new TypeError("Escena de diagrama: " + message); }
}

/** `sections`: cuántas líneas tiene cada compartimento, si la figura se divide en varios. */
function label(kind, id, text, sections) {
    check(typeof text === "string", "etiqueta inválida en " + id);
    return Object.freeze({ id: `label:${kind}:${id}`, kind, text, ...(sections && { sections: Object.freeze([...sections]) }) });
}

function register(ids, value, kind) {
    check(typeof value === "string" && value !== "" && !ids.has(value), "ID inválido o repetido de " + kind);
    ids.add(value);
}

// Las identidades del Host son inmutables y no enumerables en el modelo.
// Exponerlas explícitamente conserva edición, roles y rangos al clonar la escena.
function metadata(value) {
    if (value == null) { return null; }
    // Identidades y rangos restaurados ya están congelados en profundidad.
    if (Object.isFrozen(value)) { return value; }
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, part]) =>
        [key, part && typeof part === "object" ? metadata(part) : part])));
}

/**
 * Proyección visual previa a la medición y al trazado. El llamador ya ha
 * aislado el alcance. La escena es un árbol de datos, no una copia del AST
 * ni una vista DOM. Los índices de validación no forman parte del resultado.
 */
export function createDiagramScene(model, {
    direction = model.direction ?? DEFAULT_DIRECTION,
    connectionStyle = DEFAULT_CONNECTION_STYLE
} = {}) {
    check(Object.values(DIRECTIONS).includes(direction), "dirección desconocida");
    check(Object.values(CONNECTION_STYLES).includes(connectionStyle), "estilo de conexión desconocido");
    const groupIds = new Set();
    const nodeIds = new Set();
    const edgeIds = new Set();
    const identities = new Set();

    function identityOf(entity, type) {
        const identity = entity.identity;
        check(identity?.entityType === type, "falta la identidad de " + type);
        register(identities, identity.id, "identidad");
        return metadata(identity);
    }

    function group(scope, id, kind) {
        register(groupIds, id, "grupo");
        const local = new Set();
        const nodes = scope.nodes.map(node => {
            register(nodeIds, node.id, "nodo");
            local.add(node.id);
            const identity = identityOf(node, "node");
            check(identity.modelId === node.id && (identity.scopeId == null || identity.scopeId === id),
                "identidad de nodo fuera de su ámbito: " + node.id);
            check(Object.hasOwn(NODE_SHAPES, node.type), "tipo de nodo desconocido: " + node.type);
            return Object.freeze({
                id: node.id,
                type: node.type,
                shape: NODE_SHAPES[node.type],
                label: label("node", node.id, node.label, node.sections),
                identity,
                location: metadata(node.location),
                synthetic: node.synthetic === true,
                // El subproceso referenciado puede estar fuera del alcance visible.
                reference: metadata(node.reference)
            });
        });
        const edges = scope.edges.map(edge => {
            const identity = identityOf(edge, "edge");
            const edgeId = identity.modelId;
            register(edgeIds, edgeId, "conexión");
            check(local.has(edge.source) && local.has(edge.target),
                "conexión sin extremos en su ámbito: " + edgeId);
            check(identity.sourceNodeId === edge.source && identity.targetNodeId === edge.target,
                "extremos incompatibles con la identidad: " + edgeId);
            check(!identity.insertion || identity.insertion.scopeId === id,
                "punto de inserción fuera de su ámbito: " + edgeId);
            return Object.freeze({
                id: edgeId,
                source: edge.source,
                target: edge.target,
                label: edge.label == null ? null : label("edge", edgeId, edge.label),
                identity
            });
        });
        return Object.freeze({
            id, kind,
            title: kind === "main" ? null : label("group", id, scope.title),
            nodes: Object.freeze(nodes), edges: Object.freeze(edges)
        });
    }

    const groups = [];
    if (model.nodes.length || model.edges.length) {
        groups.push(group(model, "__main__", "main"));
    }
    for (const scope of model.subgraphs) {
        check(scope.id !== "__main__", "ámbito principal reservado");
        groups.push(group(scope, scope.id, scope.id === "top_level" ? "global" : "function"));
    }
    return Object.freeze({
        schemaVersion: DIAGRAM_SCENE_VERSION,
        direction, connectionStyle,
        groups: Object.freeze(groups)
    });
}

/**
 * Todo lo que puede cambiar el dibujo de un modelo. Dos revisiones con la misma
 * descripción se ven igual aunque sus instrucciones estén en otras líneas.
 */
export function describeDiagramDrawing(model) {
    const describe = ({ id, title, nodes, edges }) => [id, title,
        nodes.map(({ id, type, label, synthetic, reference, identity }) =>
            [id, type, label, synthetic === true, reference, { ...identity, source: undefined }]),
        edges.map(({ source, target, label, identity }) => [source, target, label, identity])];
    return model ? JSON.stringify([describe(model), model.subgraphs.map(describe)]) : "";
}
