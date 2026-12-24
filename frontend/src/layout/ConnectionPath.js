import { CONNECTION_STYLES } from "../config/ConnectionStyles.js";

// Distancia de los controles que aproxima un cuarto de círculo.
const ARC = 0.5523;
const CORNER = Object.freeze({
    [CONNECTION_STYLES.CURVED]: 28,
    [CONNECTION_STYLES.STRAIGHT]: 16,
    [CONNECTION_STYLES.ORTHOGONAL]: 0
});

// b prolonga el tramo que viene de a: mismo sentido y sin desvío apreciable.
function continues(a, b, c) {
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
    return Math.abs(ux * vy - uy * vx) <= 1e-7 * Math.hypot(ux, uy) * Math.hypot(vx, vy) &&
        ux * vx + uy * vy > 0;
}

/**
 * Dibuja una flecha sobre un recorrido ya decidido. ForwardFlow elige carriles
 * y bandas libres; aquí sólo se decide cómo se dobla en cada estilo. Todos los
 * controles quedan en el rectángulo que forman los extremos de su tramo: la
 * curva no puede salir de la banda que se reservó para ella.
 */
export function createConnectionPath(style, start, { cross, depth }) {
    const curved = style === CONNECTION_STYLES.CURVED;
    const orthogonal = style === CONNECTION_STYLES.ORTHOGONAL;
    const segments = [];
    const point = (x, y) => ({ [cross]: x, [depth]: y });
    const end = () => segments.at(-1)?.end ?? start;

    function line(x, y) {
        const from = end(), to = point(x, y);
        if (from.x === to.x && from.y === to.y) { return; }
        const last = segments.at(-1);
        if (last && !last.controls && continues(last.start, from, to)) { last.end = to; }
        else { segments.push({ start: from, end: to }); }
    }

    function curve(a, b, to) { segments.push({ start: end(), controls: [a, b], end: to }); }

    return Object.freeze({
        line,

        /** De una bifurcación a su carril. Del rombo, la curva sale hacia el
         * lado; de la base plana de `para` (`level`), perpendicular a ella. Llega
         * siguiendo el carril. near y far limitan el codo de los demás. */
        leave(x, near, far, clear, level = false) {
            const from = end();
            const dx = x - from[cross];
            if (Math.abs(dx) < 1e-7) { return; }
            if (orthogonal) {
                const middle = (near + far) / 2;
                line(from[cross], middle);
                line(x, middle);
            } else if (curved) {
                const dy = clear - from[depth];
                if (level) {
                    curve(point(from[cross], from[depth] + dy / 2), point(x, from[depth] + dy / 2), point(x, clear));
                    return;
                }
                curve(point(from[cross] + dx * 0.55, from[depth] + dy * 0.2),
                    point(x, from[depth] + dy * 0.45), point(x, clear));
            } else if (level) {
                line(from[cross], near + (far - near) / 4);
                line(x, clear);
            } else {
                line(x, far);
            }
        },

        /** Del carril a una unión. Es el recorrido inverso de leave(). El codo
         * ortogonal se acerca al destino: varias entradas bajan casi juntas.
         * `rank` cuenta las que llegan por fuera desde el mismo lado. `flat`: a
         * esa unión llega una diagonal casi horizontal. Entonces se doblan todas
         * las suyas; si no, se cruzarían. */
        join(x, y, near, far, { rank, flat }) {
            const from = end();
            const dx = x - from[cross];
            if (Math.abs(dx) < 1e-7) { line(x, y); return; }
            if (orthogonal) {
                line(from[cross], far);
                line(x, far);
                line(x, y);
                return;
            }
            line(from[cross], near);
            // Inclinar la llegada: desde un carril muy lejano rozaría el círculo
            // y la punta de la flecha no señalaría hacia la unión. Las interiores
            // llegan más verticales: paralelas no se distinguirían ni al pulsarlas.
            const dy = y - near;
            const drop = dy * 0.35;
            const reach = Math.sign(dx) * Math.min(Math.abs(dx) * 0.55, drop * 2 / (1 + rank * 0.6));
            if (curved) {
                curve(point(from[cross], near + dy * 0.55), point(x - reach, y - drop), point(x, y));
            } else {
                if (flat) { line(x - reach, y - drop); }
                line(x, y);
            }
        },

        /** Esquina en (x, y) entre un tramo de avance y otro transversal. El
         * radio cede ante el espacio disponible; nunca invade el tramo vecino. */
        corner(x, y, next, room) {
            const radius = Math.max(0, Math.min(CORNER[style], room));
            const from = end();
            const back = Math.hypot(from[cross] - x, from[depth] - y);
            const forward = Math.hypot(next[cross] - x, next[depth] - y);
            const at = (target, distance, size) => point(
                x + (target[cross] - x) * size / distance, y + (target[depth] - y) * size / distance);
            if (!radius) { line(x, y); return; }
            const exit = at(next, forward, radius);
            const entry = at(from, back, radius);
            line(entry[cross], entry[depth]);
            if (curved) {
                curve(at(from, back, radius * (1 - ARC)), at(next, forward, radius * (1 - ARC)), exit);
            } else {
                line(exit[cross], exit[depth]);
            }
        },

        /** Vértices o, en el estilo curvo, grupos de dos controles y destino. */
        points() {
            const points = [start];
            for (const { start: a, controls, end: b } of segments) {
                if (curved) {
                    const third = (from, to) => ({ x: from.x + (to.x - from.x) / 3, y: from.y + (to.y - from.y) / 3 });
                    points.push(...(controls ?? [third(a, b), third(b, a)]));
                }
                points.push(b);
            }
            return points;
        }
    });
}
