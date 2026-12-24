import { DIRECTIONS } from "../config/Directions.js";

const GAP = 40;
const TITLE_MARGIN = 20;
const TITLE_TOP = 12;

// La declaración es la primera figura del cuerpo. El título pertenece al
// marco: ni la firma ni una llamada reemplazan a ese rótulo.
function frame(group, drawing, measurements) {
    const title = group.title ? measurements.byId[group.title.id] : null;
    if (group.title && !(Number.isFinite(title?.width) && title.width >= 0 &&
        Number.isFinite(title?.height) && title.height > 0)) {
        throw new Error("Distribución de diagrama inválida: título de " + group.id);
    }
    const width = title ? Math.max(drawing.width, title.width + 2 * TITLE_MARGIN) : drawing.width;
    const header = title ? TITLE_TOP + title.height : 0;
    return { group, drawing, title, width, height: header + drawing.height, header };
}

// En TB se lee una fila de izquierda a derecha. En LR una columna de arriba
// abajo. No ordenar por tamaño: cambiaría la relación con el selector de ámbitos.
function arrange(frames, vertical, limit) {
    const across = vertical ? "width" : "height";
    const along = vertical ? "height" : "width";
    let cursor = 0, start = 0, end = 0, span = 0;
    const positions = [];
    for (const item of frames) {
        if (cursor && cursor + item[across] > limit) {
            cursor = 0;
            start = end + GAP;
        }
        positions.push(vertical ? { x: cursor, y: start } : { x: start, y: cursor });
        span = Math.max(span, cursor + item[across]);
        end = Math.max(end, start + item[along]);
        cursor += item[across] + GAP;
    }
    return { positions, width: vertical ? span : end, height: vertical ? end : span };
}

// Ensayar un número fijo de anchos en vez de todas las particiones. El
// resultado no varía por el tamaño del panel, el zoom ni la función activa.
function pack(frames, vertical) {
    const strip = arrange(frames, vertical, Infinity);
    if (frames.length <= 3) { return strip; }

    const area = frames.reduce((sum, f) => sum + (f.width + GAP) * (f.height + GAP), 0);
    const side = Math.sqrt(area);
    let best = strip;
    for (const factor of [1, 1.5, 2]) {
        const candidate = arrange(frames, vertical, side * factor);
        const size = Math.max(candidate.width, candidate.height);
        const current = Math.max(best.width, best.height);
        const space = candidate.width * candidate.height;
        if (space > strip.width * strip.height) { continue; }
        if (size < current || (size === current && space < best.width * best.height)) {
            best = candidate;
        }
    }
    return best;
}

/** Sólo compone las cajas visibles. Las referencias a otros subprocesos no
 * son conexiones físicas y nunca hacen falta para decidir su posición. */
export function placeScopes({ scene, measurements }, drawings) {
    const frames = scene.groups.map((group, i) => frame(group, drawings[i], measurements));
    const { positions, width, height } = pack(frames, scene.direction === DIRECTIONS.VERTICAL);
    if (!Number.isFinite(width) || !Number.isFinite(height)) {
        throw new Error("Distribución de diagrama inválida: extensión de los ámbitos");
    }
    const groups = frames.map((item, i) => {
        const { group, drawing, title, width, height, header } = item;
        const { x, y } = positions[i];
        const titleBox = title ? Object.freeze({
            id: group.title.id, x: x + (width - title.width) / 2, y: y + TITLE_TOP,
            width: title.width, height: title.height
        }) : null;
        const contentBox = Object.freeze({
            x: x + (width - drawing.width) / 2, y: y + header,
            width: drawing.width, height: drawing.height
        });
        return { id: group.id, kind: group.kind, x, y, width, height, titleBox, contentBox };
    });
    return { width, height, groups };
}
