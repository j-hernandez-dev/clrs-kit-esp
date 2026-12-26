/**
 * Marca de los nombres que el análisis distingue y el programa no:
 *
 * - una función del usuario que se llama igual que una de la biblioteca: con
 *   la marca, ninguna regla de la biblioteca (valor, efectos, costo o
 *   testigos) se le aplica por coincidencia de nombre;
 * - el valor de entrada de un parámetro que la función reasigna: sin marca, el
 *   nombre designa su valor actual (ver `ParameterEntryValues.js`);
 * - la constante de costo `c`, que no es una variable `c` (ver `CostUnit.js`).
 *
 * Un valor desconocido de una variable lleva además el punto del programa donde
 * lo recibe (ver `unknownValueName`).
 *
 * La presentación la quita: el usuario siempre ve el nombre que escribió.
 */
export const INTERNAL_NAME_MARK = "\u2060";

/** Delimita el punto del programa donde nace un valor desconocido. */
const POINT_MARK = "\u2061";

const MARKS = new RegExp(`${INTERNAL_NAME_MARK}|${POINT_MARK}\\d+${POINT_MARK}`, "gu");
const UNKNOWN_VALUE = new RegExp(`${POINT_MARK}\\d+${POINT_MARK}$`, "u");

export function withoutInternalMark(text) {
    return typeof text === "string"
        ? text.replace(MARKS, "")
        : text;
}

/**
 * Nombre del valor que `name` tiene desde un punto del programa y que no se
 * puede expresar con la entrada: el que queda al unir dos ramas, al salir de
 * un ciclo o al leerlo. Dos valores desconocidos de la misma variable son
 * símbolos distintos, de modo que su diferencia nunca se cancela.
 *
 * @param {string} name
 * @param {number} point Punto del programa (ver `programPoint`).
 */
export function unknownValueName(name, point) {
    return withoutInternalMark(name) + POINT_MARK + point + POINT_MARK;
}

export function isUnknownValueName(name) {
    return UNKNOWN_VALUE.test(name);
}

/** Momentos de un ciclo (o de una unión, que sólo tiene el primero). */
export const PointMoment = Object.freeze({ ARRIVAL: 0, EXIT: 1, ITERATION: 2 });

/** Entero que identifica una instrucción, y uno de sus momentos, en su función. */
export function programPoint(node, moment = PointMoment.ARRIVAL) {
    const { startLine = 0, startColumn = 0 } = node?.location ?? {};

    return (startLine * 10000 + startColumn) * 10 + moment;
}

/** Copia datos de presentación (JSON) sin la marca en ninguna cadena. */
export function stripInternalMarks(value) {
    if (typeof value === "string") {
        return withoutInternalMark(value);
    }
    if (Array.isArray(value)) {
        return Object.freeze(value.map(stripInternalMarks));
    }
    if (value != null && typeof value === "object") {
        return Object.freeze(Object.fromEntries(
            Object.entries(value).map(([key, item]) => [withoutInternalMark(key), stripInternalMarks(item)])
        ));
    }
    return value;
}
