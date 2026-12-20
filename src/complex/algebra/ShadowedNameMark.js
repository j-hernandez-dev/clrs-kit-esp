/**
 * Marca interna de una función del usuario que se llama igual que una de la
 * biblioteca. Dentro del análisis su nombre lleva esta marca, de modo que
 * ninguna regla de la biblioteca (valor, efectos, costo o testigos) se le
 * aplica por coincidencia de nombre. La presentación la quita: el usuario
 * siempre ve el nombre que escribió.
 */
export const SHADOWED_NAME_MARK = "\u2060";

export function withoutShadowMark(text) {
    return typeof text === "string"
        ? text.replaceAll(SHADOWED_NAME_MARK, "")
        : text;
}

/** Copia datos de presentación (JSON) sin la marca en ninguna cadena. */
export function stripShadowMarks(value) {
    if (typeof value === "string") {
        return withoutShadowMark(value);
    }
    if (Array.isArray(value)) {
        return Object.freeze(value.map(stripShadowMarks));
    }
    if (value != null && typeof value === "object") {
        return Object.freeze(Object.fromEntries(
            Object.entries(value).map(([key, item]) => [withoutShadowMark(key), stripShadowMarks(item)])
        ));
    }
    return value;
}
