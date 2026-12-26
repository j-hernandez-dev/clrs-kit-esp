// @ts-check

/**
 * Congela un valor y todo lo que contiene. Una revisión del diagrama no cambia:
 * así se comparte sin copiarla, y un índice hecho sobre ella sigue valiendo. Se
 * llama por cada figura de cada revisión, de ahí que no cree nada al recorrerlo.
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function freezeDeep(value) {
    if (value === null || typeof value !== "object" || Object.isFrozen(value)) { return value; }

    if (Array.isArray(value)) {
        for (const item of value) { freezeDeep(item); }
    } else {
        for (const key in value) { freezeDeep(value[key]); }
    }

    return Object.freeze(value);
}
