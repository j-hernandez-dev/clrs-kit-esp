import { DIAGRAM_EDGE_RELATIONS as REL, DIAGRAM_NODE_ROLES as ROLE } from "../../../src/api/shared/visualization.js";
import { DIRECTIONS } from "../config/Directions.js";
import { intersectFigureOutline } from "./DiagramOutline.js";

// La salida del último ciclo de un cuerpo también puede ser el retroceso
// al ciclo exterior. Si hay una sentencia siguiente la inserción es "between".
function isFeedback(identity, target) {
    if (identity.relation === REL.LOOP_BACK) { return true; }
    const { insertion } = identity;
    return identity.relation === REL.LOOP_EXIT &&
        insertion?.position === "end" && insertion.branch === "body" &&
        (target.identity.role === ROLE.LOOP_DECISION || target.identity.role === ROLE.FOR_PREPARATION);
}

function departure(identity, source) {
    switch (identity.relation) {
        case REL.BRANCH_CHAIN:
        case REL.LOOP_EXIT: return "no";
        case REL.LOOP_ENTRY: return "yes";
        case REL.BRANCH: return identity.insertion?.branch === "else" ? "no" : "yes";
        case REL.LOOP_BACK:
            // Cuerpo vacío: el Sí vuelve a la propia decisión o preparación.
            return source.identity.role === ROLE.LOOP_DECISION ? "yes" : "back";
        default: return "flow";
    }
}

function rank({ role }) {
    return role === "yes" ? -1 : role === "no" ? 1 : 0;
}

// Un lado es la preferencia de salida para la disposición, no una cara
// rectangular ficticia. El anclaje se proyecta hasta el contorno verdadero.
function attachment(figure, side, offset) {
    const { width, height } = figure;
    switch (side) {
        case "north": return intersectFigureOutline(figure, offset * width, -height);
        case "south": return intersectFigureOutline(figure, offset * width, height);
        case "west": return intersectFigureOutline(figure, -width, offset * height);
        case "east": return intersectFigureOutline(figure, width, offset * height);
        default: throw new TypeError("Lado de conexión desconocido.");
    }
}

/** Dos puertos por flecha física. No se crean puertos por referencia a función. */
export function createDiagramPorts(scene, figures) {
    const vertical = scene.direction === DIRECTIONS.VERTICAL;
    const entry = vertical ? "north" : "west";
    const exit = vertical ? "south" : "east";
    const back = vertical ? "east" : "south";
    const byId = {}, byNodeId = {}, byEdgeId = {};

    for (const group of scene.groups) {
        const nodes = new Map(group.nodes.map(node => [node.id, node]));
        const sides = new Map();
        const position = new Map();
        const joins = new Map();
        // Uniones con una rama que llega por la izquierda: la del Sí inicial.
        const centered = new Set();
        function reserve(node, edgeId, end, role, side) {
            const id = `port:${edgeId}:${end}`;
            const key = `${node.id}:${side}`;
            if (!sides.has(key)) { sides.set(key, []); }
            sides.get(key).push({ id, edgeId, nodeId: node.id, end, role, side });
            return id;
        }
        for (const node of group.nodes) {
            const figure = figures.byId[node.id];
            if (figure?.id !== node.id || figure.shape !== node.shape) {
                throw new TypeError("Geometría incompatible con el nodo " + node.id);
            }
            position.set(node.id, position.size);
            byNodeId[node.id] = [];
        }
        for (const edge of group.edges) {
            const source = nodes.get(edge.source), target = nodes.get(edge.target);
            if (!source || !target) { throw new TypeError("Conexión fuera de su ámbito: " + edge.id); }
            const from = departure(edge.identity, source);
            const to = isFeedback(edge.identity, target) ? "back" : target.type === "merge" ? "join" : "entry";
            if (to === "join") {
                // Las ramas llegan en orden estructural. El No ausente parte del
                // rombo (anterior al Sí en el modelo), pero ocupa el último carril.
                const branch = edge.identity.insertion?.branch;
                joins.set(edge.id, branch === "else" ? nodes.size : position.get(source.id));
                if (branch === "then") { centered.add(target.id); }
            }
            byEdgeId[edge.id] = Object.freeze({
                source: reserve(source, edge.id, "source", from, from === "back" ? back : exit),
                target: reserve(target, edge.id, "target", to, to === "back" ? back : entry)
            });
        }

        for (const ports of sides.values()) {
            // La cadena de "sino si" puede emitirse antes que su rama afirmativa.
            // El No de ciclo continúa en el eje. El Sí sale hacia el lado
            // del regreso para que éste pueda rodear el cuerpo sin cortar el No.
            const owner = nodes.get(ports[0].nodeId);
            const loop = owner.identity.role === ROLE.LOOP_DECISION && ports.some(port => port.role === "yes");
            if (loop) {
                ports.sort((a, b) => rank(b) - rank(a));
            } else if (ports.length > 1) {
                const order = port => port.role === "join" ? joins.get(port.edgeId) : rank(port);
                ports.sort((a, b) => order(a) - order(b));
            }
            // Si la primera rama retorna, todas las demás llegan por la derecha.
            const oneSided = owner.type === "merge" && ports.length > 1 && !centered.has(owner.id);
            for (const [i, port] of ports.entries()) {
                // Centros de intervalos en (-1, 1): ni esquinas compartidas
                // entre lados ni dos anclajes superpuestos en el mismo lado.
                const offset = loop ? (port.role === "yes" ? 0.5 : 0)
                    : oneSided ? (i + 0.5) / ports.length : (2 * i + 1) / ports.length - 1;
                const point = attachment(figures.byId[port.nodeId], port.side, offset);
                byId[port.id] = Object.freeze({ ...port, ...point });
                byNodeId[port.nodeId].push(port.id);
            }
        }
        for (const node of group.nodes) { Object.freeze(byNodeId[node.id]); }
    }
    return Object.freeze({
        byId: Object.freeze(byId), byNodeId: Object.freeze(byNodeId), byEdgeId: Object.freeze(byEdgeId)
    });
}
