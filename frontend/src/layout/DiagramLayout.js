import { distributeFlow } from "./ForwardFlow.js";
import { placeScopes } from "./ScopeLayout.js";

const EPSILON = 1e-5;

function inside(point, bounds, id) {
    if (!(point.x >= -EPSILON && point.y >= -EPSILON && point.x <= bounds.width + EPSILON && point.y <= bounds.height + EPSILON)) {
        throw new Error("Distribución de diagrama inválida: coordenadas de " + id);
    }
}

// Una sola traslación por ámbito, también para codos, controles y rótulos.
function placeDrawing(frame, drawing, group, { byEdgeId }) {
    const origin = frame.contentBox;
    function absolute(point, id) {
        inside(point, drawing, id);
        return { x: point.x + origin.x, y: point.y + origin.y };
    }
    function box(id, rect) {
        const { width, height } = rect;
        const position = absolute(rect, id);
        inside({ x: rect.x + width, y: rect.y + height }, drawing, id);
        return Object.freeze({ id, ...position, width, height });
    }
    const nodes = group.nodes.map(({ id }, i) => box(id, drawing.nodes[i]));
    const edges = group.edges.map(({ id, source, target, label }, i) => {
        const { points, labelBox } = drawing.edges[i];
        return Object.freeze({
            id, source, target, sourcePort: byEdgeId[id].source, targetPort: byEdgeId[id].target,
            points: Object.freeze(points.map(point => Object.freeze(absolute(point, id)))),
            labelBox: labelBox && box(label.id, labelBox)
        });
    });
    return Object.freeze({ ...frame, nodes: Object.freeze(nodes), edges: Object.freeze(edges) });
}

/**
 * Distribuye cada ámbito por su estructura y compone el conjunto. Todas las
 * posiciones son absolutas en píxeles CSS antes del zoom, incluidos puntos y
 * rótulos. El resultado es inmutable y sigue el orden de la escena.
 */
export function createDiagramLayout(input) {
    const { scene, ports } = input;
    const drawings = scene.groups.map(group => distributeFlow(input, group));
    const { width, height, groups: frames } = placeScopes(input, drawings);
    const groups = frames.map((frame, i) => placeDrawing(frame, drawings[i], scene.groups[i], ports));
    return Object.freeze({ direction: scene.direction, connectionStyle: scene.connectionStyle,
        width, height, groups: Object.freeze(groups) });
}
