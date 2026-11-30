// @ts-check

/** @param {unknown} value @returns {value is Record<string, unknown>} */
export function isWebviewRecord(value) {
    if (value === null || typeof value !== "object") { return false; }
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

/** @param {unknown} value @param {number} maximum @returns {value is string} */
export function isWebviewText(value, maximum) {
    return typeof value === "string" && value.length <= maximum;
}

/** @typedef {{units: number, items: number, depth: number}} WebviewBudget */

/**
 * La API de VS Code ya deserializó el mensaje al llegar aquí. El presupuesto
 * limita el trabajo posterior sin volver a serializar datos no confiables.
 * @param {unknown} value @param {WebviewBudget} limit
 */
export function fitsWebviewData(value, limit) {
    let units = limit.units;
    let items = limit.items;
    /** @param {unknown} item @param {number} depth @returns {boolean} */
    function visit(item, depth) {
        if (--items < 0 || depth > limit.depth || (units -= 4) < 0) { return false; }
        if (typeof item === "string") { return (units -= item.length) >= 0; }
        if (typeof item === "number") { return Number.isFinite(item); }
        if (item == null || typeof item === "boolean") { return true; }
        if (Array.isArray(item)) {
            if (item.length > items || Object.getPrototypeOf(item) !== Array.prototype) { return false; }
            // El transporte usa JSON. No se recorren propiedades arbitrarias de un arreglo.
            for (let i = 0; i < item.length; i += 1) {
                const field = Object.getOwnPropertyDescriptor(item, String(i));
                if (!field || !("value" in field) || !visit(field.value, depth + 1)) { return false; }
            }
            return true;
        }
        if (!isWebviewRecord(item)) { return false; }
        for (const key in item) {
            const field = Object.getOwnPropertyDescriptor(item, key);
            if (!field || !("value" in field) || (units -= key.length + 2) < 0 || !visit(field.value, depth + 1)) {
                return false;
            }
        }
        return true;
    }
    return visit(value, 0);
}
