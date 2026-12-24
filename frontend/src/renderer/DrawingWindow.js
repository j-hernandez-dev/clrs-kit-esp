// Se monta medio lienzo más por cada lado: desplazarse no deja huecos ni obliga
// a cambiar de piezas en cada fotograma.
const MARGIN = 0.5;
// Área montada respecto de la visible a partir de la cual sobra casi todo.
const OVERSIZED = 16;
// Altura en pantalla, en píxeles, por debajo de la cual un texto no se lee.
const LEGIBLE = 3;

/** Recuadro que contiene todos los puntos, incluidos los controles de una curva. */
export function getExtent(points, from = 0, to = points.length) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let i = from; i < to; i++) {
        const { x, y } = points[i];
        if (x < left) { left = x; }
        if (x > right) { right = x; }
        if (y < top) { top = y; }
        if (y > bottom) { bottom = y; }
    }
    return { left, top, right, bottom };
}

export function toExtent({ x, y, width, height }) { return { left: x, top: y, right: x + width, bottom: y + height }; }

export function overlaps(a, b) {
    return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

/**
 * Una flecha larga, como la vuelta de un ciclo, puede rodear el área visible sin
 * pasar por ella, o atravesarla con sus dos extremos fuera. Decide cada tramo:
 * una curva nunca sale del recuadro de sus controles.
 */
export function crossesArea(points, curved, area) {
    const stride = curved && points.length > 2 ? 3 : 1;
    for (let i = 0; i + stride < points.length; i += stride) {
        if (overlaps(getExtent(points, i, i + stride + 1), area)) { return true; }
    }
    return false;
}

const contains = (a, b) => a.left <= b.left && a.top <= b.top && a.right >= b.right && a.bottom >= b.bottom;
const measure = ({ left, top, right, bottom }) => Math.max(0, right - left) * Math.max(0, bottom - top);

/**
 * Mantiene montado lo que se ve. `setArea(area, detailed)` recibe el área en
 * unidades del diagrama y si a ese tamaño se leen los textos. No se busca en un
 * índice espacial: comparar todas las piezas de 10 000 figuras tarda menos de un
 * milisegundo, y el índice habría que rehacerlo con cada cambio del programa.
 */
export function followViewport(viewport, fontSize, setArea) {
    let mounted = null;
    let started = false;

    function update({ pan, sizes }) {
        // El primer aviso es el ajuste de la biblioteca, antes del encuadre.
        if (!started) { return; }
        const { width, height, realZoom } = sizes;
        if (!(realZoom > 0) || !(width > 0) || !(height > 0)) { return; }
        const visible = {
            left: -pan.x / realZoom, top: -pan.y / realZoom, right: (width - pan.x) / realZoom, bottom: (height - pan.y) / realZoom
        };
        const detailed = fontSize * realZoom >= LEGIBLE;
        if (mounted?.detailed === detailed && contains(mounted.area, visible) &&
            measure(mounted.area) <= OVERSIZED * measure(visible)) { return; }
        const dx = (visible.right - visible.left) * MARGIN, dy = (visible.bottom - visible.top) * MARGIN;
        mounted = {
            detailed, area: { left: visible.left - dx, top: visible.top - dy, right: visible.right + dx, bottom: visible.bottom + dy }
        };
        setArea(mounted.area, detailed);
    }

    const unsubscribe = viewport.subscribe(update);
    started = true;
    return unsubscribe;
}
