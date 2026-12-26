/**
 * Geometría de la gráfica de crecimiento, común a la vista y al PDF. Los datos son los
 * de `conclusion.growth`: un valor por cada tamaño de entrada, desde 0.
 */

/** Tamaños que llevan número en el eje horizontal. */
export const SIZE_TICKS = Object.freeze([0, 2, 4, 6, 8, 10]);
/** Cuánto se redondea la curva al pasar por cada punto. */
const TENSION = 0.3;

/** Valores del eje vertical, de 0 a un número «redondo» que cubre la curva. */
export function timeTicks(samples) {
    const maximum = Math.max(...samples);
    const step = tickStep(maximum);

    return Array.from({ length: Math.max(1, Math.ceil(maximum / step - 1e-9)) + 1 }, (_, index) => index * step);
}

/** Separación de 1, 2 o 5 por una potencia de diez, para unas cinco marcas. */
function tickStep(maximum) {
    const raw = Math.max(maximum, 1) / 5;
    const power = 10 ** Math.floor(Math.log10(raw));
    const factor = [1, 2, 5, 10].find(value => value * power >= raw * (1 - 1e-9)) ?? 10;

    return factor * power;
}

/**
 * Curva suave por los puntos, sin salir del área de la gráfica.
 *
 * @param {readonly number[]} samples
 * @param {{ left: number, right: number, top: number, bottom: number }} area
 * @returns {[string, ...number[]][]} Comandos M y C.
 */
export function growthCurve(samples, area) {
    const highest = timeTicks(samples).at(-1);
    const points = samples.map((time, size) => [
        area.left + (area.right - area.left) * size / (samples.length - 1),
        area.bottom - (area.bottom - area.top) * time / highest
    ]);
    const clamp = value => Math.min(area.bottom, Math.max(area.top, value));
    const controls = points.map((point, index) => {
        const previous = points[index - 1] ?? point;
        const next = points[index + 1] ?? point;
        const before = Math.hypot(point[0] - previous[0], point[1] - previous[1]);
        const after = Math.hypot(next[0] - point[0], next[1] - point[1]);
        const total = before + after || 1;
        const slope = [next[0] - previous[0], next[1] - previous[1]];

        return {
            before: [point[0] - slope[0] * TENSION * before / total, clamp(point[1] - slope[1] * TENSION * before / total)],
            after: [point[0] + slope[0] * TENSION * after / total, clamp(point[1] + slope[1] * TENSION * after / total)]
        };
    });

    return points.map((point, index) => index === 0
        ? ["M", ...point]
        : ["C", ...controls[index - 1].after, ...controls[index].before, ...point]);
}

/** Parte del color de los órdenes altos que lleva la curva, de 0 a 1. */
export function growthShare(rank) {
    return Math.min(1, Math.max(0, rank / 10));
}

export function formatGrowthTime(value) {
    return new Intl.NumberFormat("es-MX", {
        maximumFractionDigits: 2,
        notation: Math.abs(value) >= 1_000_000 ? "compact" : "standard"
    }).format(value);
}
