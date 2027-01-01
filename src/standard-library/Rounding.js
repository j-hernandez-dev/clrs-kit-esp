import { getStandardLibraryDefinition, StandardLibrarySymbolicEffect } from "./StandardLibraryCatalog.js";

/**
 * Las cuatro formas de redondear. Cada una lleva `x` a un entero entre `x + low` y `x + high`.
 *
 * `shifts` dice si da lo mismo sumar un entero antes o después de redondear. Quitar los decimales no lo cumple: por
 * debajo de cero redondea hacia arriba.
 */
const ROUNDINGS = Object.freeze({
    floor: rounding("floor", Math.floor, -1, 0),
    ceiling: rounding("ceiling", Math.ceil, 0, 1),
    nearest: rounding("nearest", Math.round, -0.5, 0.5),
    truncate: rounding("truncate", Math.trunc, -1, 1, false)
});

const INTEGER_TOLERANCE = 1e-10;

/**
 * Cómo redondea una función de la biblioteca, o null si no es de las que redondean.
 *
 * @param {string | undefined} name
 */
export function roundingOf(name) {
    const effect = getStandardLibraryDefinition(name)?.symbolicEffect;

    return effect?.kind === StandardLibrarySymbolicEffect.ROUNDING ? roundingToward(effect.direction) : null;
}

/** La forma de redondear que tiene ese nombre en el catálogo. */
export function roundingToward(direction) {
    return ROUNDINGS[direction];
}

/**
 * Redondear una suma de enteros y una constante sólo cambia la constante: `Piso(i - 0.5)` es `i - 1`. Da esa constante, o
 * null si depende del valor de los enteros.
 */
export function roundedConstant({ round, shifts }, constant) {
    const nearest = Math.round(constant);

    if (Math.abs(constant - nearest) < INTEGER_TOLERANCE) {
        return nearest;
    }

    return shifts ? round(constant) : null;
}

function rounding(direction, round, low, high, shifts = true) {
    return Object.freeze({
        direction,
        // Sin el cero negativo, que aquí no significa nada.
        round: value => round(value) + 0,
        low,
        high,
        shifts
    });
}
