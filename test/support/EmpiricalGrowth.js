import { evaluateLogGrowth } from "./AsymptoticNotation.js";

export const DEFAULT_GROWTH_TOLERANCE = 1.6;

function inconclusive(code, reason) {
    return { verdict: "unverifiable", code, ratio: null, reason };
}

/**
 * Contraste empírico, no prueba de equivalencia. El residuo log(T/f)
 * elimina factores constantes. Sus mayores subidas y bajadas recorren
 * TODAS las ventanas [i,j], manteniendo los extremos previos en tiempo lineal.
 */
export function checkGrowth({
    measurements, notation, variables, direction, tolerance = DEFAULT_GROWTH_TOLERANCE
}) {
    if (!["upper", "lower", "tight"].includes(direction) ||
        !Number.isFinite(tolerance) || tolerance <= 1) {
        throw new RangeError("Dirección o tolerancia de crecimiento no válida.");
    }
    const failed = measurements.find(item => item.status !== "returned");
    if (failed) {
        return inconclusive(failed.status, `Ejecución de tamaño ${failed.size}: ${failed.status}.`);
    }
    if (measurements.length < 3) {
        return inconclusive("insufficient-samples", "Se requieren al menos tres tamaños.");
    }

    const points = [];
    let previous = 0;
    for (const { size, steps } of measurements) {
        if (!Number.isSafeInteger(size) || size <= previous ||
            !Number.isSafeInteger(steps) || steps <= 0) {
            return inconclusive("invalid-sample", "Se requieren tamaños crecientes y pasos positivos.");
        }
        const expected = evaluateLogGrowth(notation, variables(size));
        if (!Number.isFinite(expected)) {
            return inconclusive("undefined-growth", `No se pudo evaluar ${notation.source} con tamaño ${size}.`);
        }
        points.push({ size, steps, expected, residual: Math.log(steps) - expected });
        previous = size;
    }

    let min = points[0];
    let max = points[0];
    let rise = 0;
    let fall = 0;
    for (const point of points) {
        rise = Math.max(rise, point.residual - min.residual);
        fall = Math.max(fall, max.residual - point.residual);
        if (point.residual < min.residual) {
            min = point;
        }
        if (point.residual > max.residual) {
            max = point;
        }
    }
    const first = points[0].residual;
    const last = points.at(-1).residual;
    const delta = last - first;
    const limit = Math.log(tolerance);
    const evidence = {
        ratio: Math.exp(delta),
        samples: points.length,
        logRise: rise,
        logFall: fall
    };
    const fast = direction !== "lower" && rise > limit;
    const slow = direction !== "upper" && fall > limit;
    if (!fast && !slow) {
        return { ...evidence, verdict: "consistent", reason: null };
    }

    // Un único salto o un pico interior no son tendencia. Exigimos un
    // punto que separe dos tramos con desvío de al menos √tolerancia.
    const sign = fast ? 1 : -1;
    const sustained = sign * delta > limit && Math.min(rise, fall) <= limit &&
        points.some(({ residual }) =>
            sign * (residual - first) >= limit / 2 &&
            sign * (last - residual) >= limit / 2);
    if (!sustained || (slow && incrementsKeepUp(points, limit))) {
        return {
            ...evidence, verdict: "unverifiable", code: "unstable-growth",
            reason: `Los tamaños no muestran una desviación sostenida frente a ${notation.source}.`
        };
    }
    return {
        ...evidence, verdict: "contradiction", code: fast ? "too-fast" : "too-slow",
        reason: `Los pasos crecen ${Math.exp(Math.abs(delta)).toFixed(2)} veces ` +
            `${fast ? "más" : "menos"} que ${notation.source} entre ${points[0].size} y ${points.at(-1).size}.`
    };
}

// Un término aditivo grande puede dominar los tamaños pequeños. Si
// ΔT/Δf se estabiliza en los dos últimos intervalos, no hay evidencia
// suficiente para refutar el piso. Calcular en logaritmos evita desbordar f.
function incrementsKeepUp(points, limit) {
    function logSlope(a, b) {
        if (a.steps >= b.steps || a.expected >= b.expected) {
            return Number.NaN;
        }
        const logDifference = b.expected + Math.log(-Math.expm1(a.expected - b.expected));
        return Math.log(b.steps - a.steps) - logDifference;
    }
    const early = logSlope(points.at(-3), points.at(-2));
    const late = logSlope(points.at(-2), points.at(-1));
    return late - early >= -limit;
}
