import { alignForwardFlow } from "./ForwardFlow.js";
import { placeScopes } from "./ScopeLayout.js";

const EPSILON = 1e-5;

function check(ok, message) {
    if (!ok) { throw new Error("Distribución de diagrama inválida: " + message); }
}

function index(items, expected, kind) {
    check(Array.isArray(items) && items.length === expected.length, "cantidad de " + kind);
    const map = new Map(items.map(item => [item.id, item]));
    check(expected.every(item => map.has(item.id)), "identidades de " + kind);
    return map;
}

function inside(point, bounds, id) {
    check(Number.isFinite(point?.x) && Number.isFinite(point.y) &&
        point.x >= -EPSILON && point.y >= -EPSILON &&
        point.x <= bounds.width + EPSILON && point.y <= bounds.height + EPSILON,
        "coordenadas de " + id);
}

function box(id, rect, bounds) {
    inside(rect, bounds, id);
    const { x, y, width, height } = rect;
    check(Number.isFinite(width) && Number.isFinite(height) && width >= 0 && height >= 0,
        "tamaño de " + id);
    inside({ x: x + width, y: y + height }, bounds, id);
    return { id, x, y, width, height };
}

function normalizeGroup(input, group, raw) {
    const { figures, measurements, ports } = input;
    check(raw && Number.isFinite(raw.width) && raw.width > 0 &&
        Number.isFinite(raw.height) && raw.height > 0, "límites de " + group.id);
    const placed = index(raw.children, group.nodes, "figuras");
    const routed = index(raw.edges, group.edges, "conexiones");
    const nodes = group.nodes.map(({ id }) => {
        const rect = placed.get(id);
        const figure = figures.byId[id];
        check(rect.width === figure.width && rect.height === figure.height, "figura redimensionada " + id);
        return box(id, rect, raw);
    });

    function endpoint(point, portId) {
        const port = ports.byId[portId];
        const node = placed.get(port.nodeId);
        const x = node.x + port.x, y = node.y + port.y;
        inside(point, raw, portId);
        check(Math.hypot(x - point.x, y - point.y) <= EPSILON, "anclaje " + portId);
        // Conservar el contacto exacto del contorno, sin el redondeo del motor.
        return { x, y };
    }

    const edges = group.edges.map(({ id, source, target, label }) => {
        const edge = routed.get(id);
        const pair = ports.byEdgeId[id];
        check(edge.sources?.length === 1 && edge.sources[0] === pair.source &&
            edge.targets?.length === 1 && edge.targets[0] === pair.target, "extremos de " + id);
        // No hay hiperaristas ni cruces de ámbito. Una sección por flecha.
        check(edge.sections?.length === 1, "sección de " + id);
        const section = edge.sections[0];
        check(section.incomingShape === pair.source && section.outgoingShape === pair.target,
            "sentido de " + id);
        const points = [
            endpoint(section.startPoint, pair.source),
            ...(section.bendPoints ?? []).map(point => {
                inside(point, raw, id);
                return { x: point.x, y: point.y };
            }),
            endpoint(section.endPoint, pair.target)
        ];
        let labelBox = null;
        if (label) {
            const measured = measurements.byId[label.id];
            const rect = edge.labels?.[0];
            check(edge.labels?.length === 1 && rect?.id === label.id &&
                rect.width >= measured.width && rect.height >= measured.height, "rótulo de " + id);
            labelBox = box(label.id, rect, raw);
        }
        return { id, source, target, sourcePort: pair.source, targetPort: pair.target, points, labelBox };
    });
    const drawing = { width: raw.width, height: raw.height, nodes, edges };
    alignForwardFlow(input, group, drawing);
    return drawing;
}

// Una sola traslación por ámbito, también para codos, controles y rótulos.
// Sólo se modifica la copia local, nunca el modelo ni los resultados de ELK.
function translateGroup(frame, drawing) {
    const { nodes, edges } = drawing;
    const origin = frame.contentBox;
    function absolute(point) {
        inside(point, drawing, point.id ?? "ruta");
        if (point.width !== undefined) {
            inside({ x: point.x + point.width, y: point.y + point.height }, drawing, point.id);
        }
        point.x += origin.x;
        point.y += origin.y;
        return Object.freeze(point);
    }
    for (const node of nodes) { absolute(node); }
    for (const edge of edges) {
        if (edge.labelBox) { absolute(edge.labelBox); }
        for (const point of edge.points) { absolute(point); }
        Object.freeze(edge.points);
        Object.freeze(edge);
    }
    return Object.freeze({
        ...frame, nodes: Object.freeze(nodes), edges: Object.freeze(edges)
    });
}

/** Normalizar por ID, no por el orden de respuesta. Todas las posiciones
 * son absolutas en píxeles CSS antes del zoom, incluidos puntos y rótulos. */
export function createDiagramLayout(input, results) {
    const { scene } = input;
    check(results.length === scene.groups.length, "cantidad de ámbitos");
    const drawings = scene.groups.map((group, i) => normalizeGroup(input, group, results[i]));
    const { width, height, groups: frames } = placeScopes(input, drawings);
    const groups = frames.map((frame, i) => translateGroup(frame, drawings[i]));
    return Object.freeze({ direction: scene.direction, connectionStyle: scene.connectionStyle,
        width, height, groups: Object.freeze(groups) });
}
