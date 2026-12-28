import { NAME_GAP } from "./DiagramLabelMetrics.js";

// Píxeles CSS antes del zoom. Los contornos describen el eje del trazo:
// engrosarlo al seleccionar o ejecutar una figura no cambia su tamaño.
const FIGURE_PADDING = 8;
const BAR_INSET = 8;
const MERGE_RADIUS = 4;
const NONE = Object.freeze([]);
const RECTANGLE = Object.freeze({ kind: "rect", radius: 0 });

function polygon(...points) {
    // Orden horario con el origen en la esquina superior izquierda. El
    // último lado vuelve al primer vértice sin duplicarlo.
    return Object.freeze({
        kind: "polygon",
        points: Object.freeze(points.map(([x, y]) => Object.freeze({ x, y })))
    });
}

function contour(shape, box, lineHeight) {
    const w = box.width + 2 * FIGURE_PADDING;
    const h = Math.max(box.height, lineHeight) + 2 * FIGURE_PADDING;
    switch (shape) {
        case "rect":
            return { width: w, height: h, outline: RECTANGLE };
        case "compartments":
            // El nombre tiene menos margen que el resto, también por arriba.
            return {
                width: w, height: h - FIGURE_PADDING + NAME_GAP, outline: RECTANGLE, labelTop: NAME_GAP,
                rules: Object.freeze((box.dividers ?? NONE).map(y => y + NAME_GAP))
            };
        case "subroutine":
            return {
                width: w + 2 * BAR_INSET, height: h, outline: RECTANGLE,
                bars: Object.freeze([BAR_INSET, w + BAR_INSET])
            };
        case "terminal":
            // Los semicírculos quedan fuera de la zona de texto incluso
            // con una firma o un retorno de varias líneas.
            return {
                width: box.width + h, height: h,
                outline: Object.freeze({ kind: "rect", radius: h / 2 })
            };
        case "diamond": {
            // El rectángulo con margen cabe si w/W + h/H <= 1.
            // La media geométrica satisface la igualdad sin forzar W = H.
            const extra = Math.sqrt(w * h);
            const width = w + extra;
            const height = h + extra;
            return {
                width, height,
                outline: polygon([width / 2, 0], [width, height / 2], [width / 2, height], [0, height / 2])
            };
        }
        case "hexagon": {
            const tip = Math.min(w, h) / 4;
            const width = w + 2 * tip;
            return {
                width, height: h,
                outline: polygon([tip, 0], [width - tip, 0], [width, h / 2],
                    [width - tip, h], [tip, h], [0, h / 2])
            };
        }
        case "parallelogram": {
            const slant = Math.min(w, h) / 2;
            const width = w + 2 * slant;
            return {
                width, height: h,
                outline: polygon([slant, 0], [width, 0], [width - slant, h], [0, h])
            };
        }
        case "circle":
            if (box.width || box.height) { throw new RangeError("Una unión no admite texto."); }
            return {
                width: 2 * MERGE_RADIUS, height: 2 * MERGE_RADIUS,
                outline: Object.freeze({ kind: "circle", radius: MERGE_RADIUS })
            };
        default:
            throw new TypeError("Forma de diagrama desconocida: " + shape);
    }
}

/**
 * Geometría local de la escena visible. Reutilizable para disposición,
 * conectores y dibujo sin depender del motor, de un tema o del DOM.
 * Las barras son abscisas de segmentos verticales de altura completa, y las reglas,
 * ordenadas de segmentos horizontales de lado a lado.
 */
export function createDiagramFigureGeometry(scene, measurements) {
    const lineHeight = measurements.font.lineHeight;
    if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
        throw new RangeError("Altura de línea inválida.");
    }
    const byId = {};
    for (const group of scene.groups) {
        for (const { id, shape, label } of group.nodes) {
            const box = measurements.byId[label.id];
            if (!box || !Number.isFinite(box.width) || box.width < 0 ||
                !Number.isFinite(box.height) || box.height < 0) {
                throw new RangeError("Medidas de etiqueta inválidas para " + id);
            }
            const { width, height, outline, bars = NONE, rules = NONE, labelTop = (height - box.height) / 2 } = contour(shape, box, lineHeight);
            if (!Number.isFinite(width) || !Number.isFinite(height)) {
                throw new RangeError("Dimensiones de figura inválidas para " + id);
            }
            const labelBox = Object.freeze({
                id: label.id, x: (width - box.width) / 2, y: labelTop,
                width: box.width, height: box.height
            });
            byId[id] = Object.freeze({ id, shape, width, height, outline, bars, rules, labelBox });
        }
    }
    return Object.freeze({ byId: Object.freeze(byId) });
}
