import { DIAGRAM_EDGE_RELATIONS as REL, DIAGRAM_NODE_ROLES as ROLE } from "../../../src/api/shared/visualization.js";
import { DIRECTIONS } from "../config/Directions.js";
import { CONNECTION_STYLES } from "../config/ConnectionStyles.js";

export const FLOW_MARGIN = 20;
export const LANE_GAP = 40;
export const LAYER_GAP = 56;
const HALF_GAP = LANE_GAP / 2;
const TURN = 16;
const TRACK_GAP = 8;
const LABEL_GAP = 8;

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

// Los ID de contenedor se comparan como valores opacos. En particular,
// el rombo de un "sino si" pertenece al contenedor de la decisión inicial,
// pero visualmente ocupa el carril No de la decisión anterior.
function plan(group, drawing, ports) {
    const first = group.nodes[0];
    if (first?.type !== "start" || !first.identity?.containerId) { return null; }
    const root = lane();
    root.attached = true;
    const lanes = [root];
    const blocks = new Map([[first.identity.containerId, root]]);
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
        // Sin retrocesos, cada figura no sintética tiene una sola entrada.
        if (i && node.type !== "merge" && incoming.get(node.id) !== 1) { return null; }
        const track = chains.get(node.id) ?? blocks.get(node.identity.containerId);
        if (!track?.attached) { return null; }
        const fork = forks.get(node.id);
        if (node.type === "decision") {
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
    if (returns.size !== feedback.size || lanes.length !== branches.size + 1) { return null; }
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

// Conservar las capas calculadas por ELK como posiciones mínimas. Si una
// rama termina en retorno, ELK no ve una dependencia entre ella y la unión:
// la continuación debe dejar libre también la última capa de esa rama.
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
        box[depth] = Math.max(box[depth], track.end + extra);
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
        const start = labelStart + Math.max(fork.yes.label?.[length] ?? 0, fork.no.label?.[length] ?? 0) + TURN;
        for (const branch of [fork.no, fork.yes]) {
            branch.end = start + (branch.items.length ? 0 : LAYER_GAP);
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
        const points = [start];
        const point = (x, y) => ({ [cross]: x, [depth]: y });

        function line(x, y) {
            const p = points.at(-1);
            if (p[cross] === x && p[depth] === y) { return; }
            if (style === CONNECTION_STYLES.CURVED) {
                // Mantener tangentes laterales no nulas al entrar en la cabecera.
                const dx = p[depth] === y ? (x - p[cross]) / 3 : 0;
                const dy = (y - p[depth]) / 3;
                points.push(point(p[cross] + dx, p[depth] + dy), point(x - dx, y - dy));
            }
            points.push(point(x, y));
        }

        function changeLane(x, near, far) {
            const previous = points.at(-1)[cross];
            if (Math.abs(x - previous) < 1e-7) { return; }
            const middle = (near + far) / 2;
            if (style === CONNECTION_STYLES.ORTHOGONAL) {
                line(previous, middle);
                line(x, middle);
            } else {
                line(previous, near);
                line(x, far);
            }
        }

        const branch = branches.get(edge.id);
        if (branch) {
            const base = source[depth] + source[length];
            changeLane(branch.center, base, base + 2 * TURN);
        }
        const loop = returns.get(edge.id);
        if (loop) {
            // La entrada de la vuelta es lateral. Un Sí vacío o un No de
            // ciclo interior bajan primero hasta su banda de salida.
            const outer = loop.channel;
            const bottom = branch ? loop.floor : start[depth];
            const top = finish[depth];
            const radius = style === CONNECTION_STYLES.ORTHOGONAL ? 0 : TURN;
            function bend(x, y, endX, endY) {
                if (!radius) { return; }
                if (style === CONNECTION_STYLES.CURVED) {
                    points.push(point(x, y), point(x, y), point(endX, endY));
                } else {
                    line(endX, endY);
                }
            }
            if (branch) {
                line(branch.center, bottom - radius);
                bend(branch.center, bottom, branch.center + radius, bottom);
            }
            line(outer - radius, bottom);
            bend(outer, bottom, outer, bottom - radius);
            line(outer, top + radius);
            bend(outer, top, outer - radius, top);
        } else if (to.role === "join") {
            // En una unión múltiple los carriles exteriores doblan más
            // cerca del destino para no cortar las entradas interiores.
            const i = order.get(to.id) ?? 0;
            const left = points.at(-1)[cross] < finish[cross];
            const shift = (left ? i : incoming.get(target.id) - 1 - i) * TRACK_GAP;
            const end = target[depth] - 8 - shift;
            changeLane(finish[cross], end - 2 * TURN, end);
        }
        line(finish[cross], finish[depth]);
        edge.points = points;
    }
}

/** Refinar la distribución local ya validada, nunca la escena ni el grafo de ELK. */
export function alignForwardFlow({ scene, ports }, group, drawing) {
    const flow = plan(group, drawing, ports);
    if (!flow) { return; }
    const axis = axes(scene.direction === DIRECTIONS.VERTICAL);
    measure(flow.lanes, axis);
    drawing[axis.length] = place(flow, axis);
    drawing[axis.breadth] = flow.root.before + flow.root.after + 2 * FLOW_MARGIN;
    route(drawing, flow, ports, scene.connectionStyle, axis);
}
