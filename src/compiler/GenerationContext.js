/**
 * Identidad léxica de los helpers dentro de un artefacto JavaScript. Una
 * compilación persistente puede usar una clave estable: el archivo es su ámbito.
 */
export function createGenerationContext(programKey = "clrs") {
    if (typeof programKey !== "string" || !/^[a-zA-Z0-9_]{1,96}$/u.test(programKey)) {
        throw new TypeError("La clave de generación debe ser un identificador interno válido.");
    }

    return Object.freeze({ programKey });
}

export const DEFAULT_GENERATION_CONTEXT = createGenerationContext();

export function normalizeGenerationContext(value = DEFAULT_GENERATION_CONTEXT) {
    if (value === DEFAULT_GENERATION_CONTEXT) { return value; }
    if (value == null || typeof value.programKey !== "string") {
        throw new TypeError("Se requiere un contexto de generación con clave interna.");
    }
    return createGenerationContext(value.programKey);
}
