import { INTERNAL_NAME_MARK, withoutInternalMark } from "./InternalNameMark.js";

/**
 * Nombre de la medida de una recursión: el tamaño que baja en cada llamada. Se
 * muestra como `n`, pero no es un parámetro `n` de la función: en
 * `F(k, n) = F(k - 1, n) + n` la medida es `k`, y el trabajo de cada nivel, `n`.
 */
export const MEASURE_NAME = `${INTERNAL_NAME_MARK}n`;

/** `n` se escribe antes que las demás medidas. */
export function isMainMeasure(name) {
    return withoutInternalMark(name) === "n";
}
