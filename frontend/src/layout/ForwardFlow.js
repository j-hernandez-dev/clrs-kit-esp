import { DIAGRAM_EDGE_RELATIONS as REL, DIAGRAM_NODE_ROLES as ROLE } from "../../../src/api/shared/visualization.js";
import { DIRECTIONS } from "../config/Directions.js";
import { createConnectionPath } from "./ConnectionPath.js";

export const FLOW_MARGIN = 20;
export const LANE_GAP = 40;
export const LAYER_GAP = 56;
const HALF_GAP = LANE_GAP / 2;
const TURN = 16;
const TRACK_GAP = 8;
const ARROW = 12;
const LABEL_GAP = 8;
// Desde un carril más lejano, la diagonal hasta una unión parece horizontal.
const FLAT_REACH = 4 * (2 * TURN + ARROW);
// Aire de la placa de un rótulo alrededor de su texto.
export const LABEL_PADDING = Object.freeze({ width: 12, height: 4 });

// El eje de avance es la profundidad; el otro eje separa las alternativas.
// No rotar el texto ni las dimensiones de las figuras al cambiar de orientación.
function axes(vertical) {
    return vertical
        ? { cross: "x", depth: "y", breadth: "width", length: "height" }
        : { cross: "y", depth: "x", breadth: "height", length: "width" };
}

function lane() {
    return { items: [], before: 0, after: 0, center: 0, end: FLOW_MARGIN };
}

// Reúne la estructura del flujo, o devuelve null si no lo es. Los ID de
// contenedor se comparan como valores opacos. En particular,
// el rombo de un "sino si" pertenece al contenedor de la decisión inicial,
// pero visualmente ocupa el carril No de la decisión anterior.
function plan(group, drawing, ports) {
    const [first] = group.nodes;
    // El diagrama vacío sólo nombra su contenedor en la flecha que admite figuras.
    const body = first?.identity?.containerId ?? group.edges[0]?.identity.insertion?.containerId;
    if (first?.type !== "start" || !body) { return null; }
    const root = lane();
    root.attached = true;
    const lanes = [root];
    // Carriles sin flecha: el modelo no sigue la salida de un ciclo inalcanzable.
    let silent = 0;
    const blocks = new Map([[body, root]]);
    const chains = new Map();
    const forks = new Map();
    const branches = new Map();
    const incoming = new Map();
    const prepared = new Map();
    const feedback = new Map();
    const returns = new Map();
    const boxes = new Map(drawing.nodes.map(box => [box.id, box]));
    const preparations = new Set();
    for (const node of group.nodes) {
        if (node.identity.role === ROLE.FOR_PREPARATION) { preparations.add(node.id); }
    }
    for (const [i, edge] of group.edges.entries()) {
        const { relation, insertion } = edge.identity;
        const { source, target } = ports.byEdgeId[edge.id];
        const role = ports.byId[source].role;
        // La salida No del último ciclo anidado también puede volver a la
        // cabecera exterior. El puerto de llegada distingue ambos sentidos.
        if (ports.byId[target].role === "back") {
            if (feedback.has(edge.target)) { return null; }
            feedback.set(edge.target, edge.id);
        } else {
            incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
        }
        if (preparations.has(edge.source)) { prepared.set(edge.target, edge.source); }
        if (role !== "yes" && role !== "no") { continue; }
        const branch = lane();
        branch.label = drawing.edges[i].labelBox;
        branch.beforeLabel = relation === REL.BRANCH ? role === "yes" : relation === REL.LOOP_EXIT;
        if (!forks.has(edge.source)) { forks.set(edge.source, {}); }
        if (forks.get(edge.source)[role]) { return null; }
        forks.get(edge.source)[role] = branch;
        branches.set(edge.id, branch);
        if (relation === REL.BRANCH_CHAIN) { chains.set(edge.target, branch); }
        else if (relation === REL.LOOP_EXIT || relation === REL.LOOP_BACK) {
            // La salida del ciclo y el cuerpo vacío no abren un bloque nuevo.
            continue;
        } else if (insertion && !blocks.has(insertion.containerId)) { blocks.set(insertion.containerId, branch); }
        else { return null; }
    }
    for (const [i, node] of group.nodes.entries()) {
        // Sin contar los retrocesos, sólo una unión tiene varias entradas. Una
        // instrucción después de `retornar` no tiene ninguna y sigue en su carril.
        if (i && node.type !== "merge" && incoming.get(node.id) > 1) { return null; }
        const track = chains.get(node.id) ?? blocks.get(node.identity.containerId ?? body);
        if (!track?.attached) { return null; }
        const fork = forks.get(node.id);
        if (node.type === "decision") {
            if (fork?.yes && !fork.no && node.identity.role === ROLE.LOOP_DECISION) {
                fork.no = lane();
                silent++;
            }
            if (!fork?.yes || !fork.no) { return null; }
            if (fork.yes.attached || fork.no.attached) { return null; }
            if (node.identity.role === ROLE.LOOP_DECISION) {
                const head = prepared.get(node.id) ?? node.id;
                const edgeId = feedback.get(head);
                fork.loop = { head: boxes.get(head), feedback: edgeId, drop: branches.has(edgeId) };
                if (edgeId) { returns.set(edgeId, fork.loop); }
            }
            fork.yes.attached = fork.no.attached = true;
            lanes.push(fork.yes, fork.no);
        }
        track.items.push({ box: drawing.nodes[i], fork });
    }
    if (returns.size !== feedback.size || lanes.length !== branches.size + silent + 1) { return null; }
    return { root, lanes, branches, incoming, returns, boxes };
}

// Una envolvente por lado: un anidamiento profundo sólo suma el ancho real
// de sus ramas, sin duplicar el lado más ancho a cada nivel.
function measure(lanes, { breadth }) {
    for (let i = lanes.length - 1; i >= 0; i--) {
        const track = lanes[i];
        if (track.label) {
            track[track.beforeLabel ? "before" : "after"] = track.label[breadth] + LABEL_GAP;
        }
        for (const { box, fork } of track.items) {
            track.before = Math.max(track.before, box[breadth] / 2);
            track.after = Math.max(track.after, box[breadth] / 2);
            if (fork?.loop) {
                const { yes, no, loop } = fork;
                // El canal rodea también el hexágono y todos los carriles
                // anidados. Los ciclos consecutivos reutilizan el espacio.
                const body = LANE_GAP + yes.before + yes.after;
                const outer = Math.max(box[breadth] / 2, loop.head[breadth] / 2, body);
                loop.extent = outer + (loop.feedback ? LANE_GAP : 0);
                track.before = Math.max(track.before, no.before);
                track.after = Math.max(track.after, loop.extent);
            } else if (fork) {
                const { yes, no } = fork;
                track.before = Math.max(track.before, HALF_GAP + yes.before + yes.after);
                track.after = Math.max(track.after, HALF_GAP + no.before + no.after);
            }
        }
    }
}

// Cada carril avanza por su cuenta. La continuación de una decisión o de un ciclo
// empieza después de la rama más larga, también si ésta termina en un retorno.
function place({ root, incoming }, { cross, depth, breadth, length }) {
    let end = 0;
    root.center = FLOW_MARGIN + root.before;
    const stack = [{ track: root, index: 0 }];
    while (stack.length) {
        const frame = stack.at(-1);
        const { track } = frame;
        if (frame.waiting) {
            track.end = Math.max(frame.waiting.yes.end, frame.waiting.no.end);
            const { loop } = frame.waiting;
            if (loop?.drop) {
                // Si el cuerpo está vacío o termina en otro ciclo, la vuelta
                // sale por abajo y necesita una banda libre bajo todo el cuerpo.
                track.end += 2 * TURN;
                loop.floor = track.end - LAYER_GAP;
                end = Math.max(end, loop.floor);
            }
            frame.waiting = null;
        }
        const item = track.items[frame.index++];
        if (!item) {
            stack.pop();
            continue;
        }
        const { box, fork } = item;
        box[cross] = track.center - box[breadth] / 2;
        const extra = Math.max(0, (incoming.get(box.id) ?? 0) - 2) * TRACK_GAP;
        box[depth] = track.end + extra;
        const bottom = box[depth] + box[length];
        end = Math.max(end, bottom);
        track.end = bottom + LAYER_GAP;
        if (!fork) { continue; }

        frame.waiting = fork;
        if (fork.loop) {
            fork.yes.center = track.center + LANE_GAP + fork.yes.before;
            fork.no.center = track.center;
            fork.loop.channel = track.center + fork.loop.extent;
        } else {
            fork.yes.center = track.center - HALF_GAP - fork.yes.after;
            fork.no.center = track.center + HALF_GAP + fork.no.before;
        }
        const labelStart = bottom + 2 * TURN;
        const labelLength = Math.max(fork.yes.label?.[length] ?? 0, fork.no.label?.[length] ?? 0);
        for (const branch of [fork.no, fork.yes]) {
            // Hasta aquí sólo hay rótulos por fuera del carril: queda libre
            // para la curva, y el resto es recto hasta la flecha.
            branch.clear = labelStart + labelLength;
            // El rótulo ocupa una capa propia, con la misma separación a cada lado.
            branch.end = bottom + labelLength + 2 * LAYER_GAP;
            if (branch.label) {
                branch.label[cross] = branch.center + (branch.beforeLabel ? -LABEL_GAP - branch.label[breadth] : LABEL_GAP);
                branch.label[depth] = labelStart;
            }
            stack.push({ track: branch, index: 0 });
        }
    }
    return end + FLOW_MARGIN;
}

// Las transiciones entre carriles se limitan a bandas libres debajo del
// rombo y antes de la unión. En medio, incluso el No vacío tiene carril.
function route(drawing, { branches, incoming, returns, boxes }, ports, style, { cross, depth, length }) {
    // Uniones a las que llega algún carril lejano.
    const flat = new Set();
    for (const { id, source, target, sourcePort, targetPort } of drawing.edges) {
        if (ports.byId[targetPort].role !== "join") { continue; }
        const from = branches.get(id)?.center ?? boxes.get(source)[cross] + ports.byId[sourcePort][cross];
        if (Math.abs(from - boxes.get(target)[cross]) > FLAT_REACH) { flat.add(target); }
    }
    const order = new Map();
    for (const [node, count] of incoming) {
        if (count < 2) { continue; }
        let index = 0;
        for (const id of ports.byNodeId[node]) {
            if (ports.byId[id].role === "join") { order.set(id, index++); }
        }
    }
    for (const edge of drawing.edges) {
        const source = boxes.get(edge.source), target = boxes.get(edge.target);
        const from = ports.byId[edge.sourcePort], to = ports.byId[edge.targetPort];
        const start = { x: source.x + from.x, y: source.y + from.y };
        const finish = { x: target.x + to.x, y: target.y + to.y };
        const path = createConnectionPath(style, start, { cross, depth });
        const point = (x, y) => ({ [cross]: x, [depth]: y });

        const branch = branches.get(edge.id);
        if (branch) {
            const base = source[depth] + source[length];
            path.leave(branch.center, base, base + 2 * TURN, branch.clear);
        }
        const loop = returns.get(edge.id);
        if (loop) {
            // La entrada de la vuelta es lateral. Un Sí vacío o un No de
            // ciclo interior bajan primero hasta su banda de salida.
            const outer = loop.channel;
            const bottom = branch ? loop.floor : start[depth];
            const top = finish[depth];
            // Dos codos comparten cada tramo: repartirse su longitud y dejar
            // recto el final, donde se orienta la punta de la flecha.
            const rise = (bottom - top) / 2;
            const width = branch ? (outer - branch.center) / 2 : outer - start[cross];
            if (branch) {
                path.corner(branch.center, bottom, point(outer, bottom), Math.min(width, 2 * TURN));
            }
            path.corner(outer, bottom, point(outer, top), Math.min(width, rise));
            path.corner(outer, top, finish, Math.min(outer - finish[cross] - ARROW, rise));
        } else if (to.role === "join") {
            // En una unión múltiple los carriles exteriores doblan más
            // cerca del destino para no cortar las entradas interiores.
            const i = order.get(to.id) ?? 0;
            const left = (branch?.center ?? start[cross]) < finish[cross];
            const rank = left ? i : incoming.get(target.id) - 1 - i;
            const end = target[depth] - ARROW - rank * TRACK_GAP;
            path.join(finish[cross], finish[depth], end - 2 * TURN, end, { rank, flat: flat.has(edge.target) });
        }
        path.line(finish[cross], finish[depth]);
        edge.points = path.points();
    }
}

/**
 * Distribuye un ámbito a partir de su estructura: cada bloque ocupa un carril y
 * cada rama se abre junto a su decisión. Recorre las figuras y las flechas un
 * número fijo de veces. Rechaza un grafo que no sea el flujo de un programa CLRS.
 */
export function distributeFlow({ scene, figures, measurements, ports }, group) {
    const drawing = {
        width: 0, height: 0,
        nodes: group.nodes.map(({ id }) => {
            const { width, height } = figures.byId[id];
            return { id, x: 0, y: 0, width, height };
        }),
        edges: group.edges.map(({ id, source, target, label }) => {
            const text = label && measurements.byId[label.id];
            return {
                id, source, target, sourcePort: ports.byEdgeId[id].source, targetPort: ports.byEdgeId[id].target, points: [],
                labelBox: text ? { x: 0, y: 0, width: text.width + LABEL_PADDING.width, height: text.height + LABEL_PADDING.height } : null
            };
        })
    };
    const flow = plan(group, drawing, ports);
    if (!flow) { throw new Error("El diagrama no tiene la estructura de un flujo CLRS: " + group.id); }
    const axis = axes(scene.direction === DIRECTIONS.VERTICAL);
    measure(flow.lanes, axis);
    drawing[axis.length] = place(flow, axis);
    drawing[axis.breadth] = flow.root.before + flow.root.after + 2 * FLOW_MARGIN;
    route(drawing, flow, ports, scene.connectionStyle, axis);
    return drawing;
}
