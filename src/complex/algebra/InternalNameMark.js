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
 * lo recibe (ver `unknownValueName`), y la vuelta de un ciclo, su variable (ver
 * `turnName`). Lo que se lee con un puntero lleva dos marcas (ver `readValueName`),
 * y la función que elige entre los métodos con un nombre, un punto (ver
 * `methodChoiceName`).
 *
 * La presentación la quita: el usuario siempre ve el nombre que escribió.
 */
export const INTERNAL_NAME_MARK = "\u2060";

/** Delimita el punto del programa donde nace un valor desconocido. */
const POINT_MARK = "\u2061";

const MARKS = new RegExp(`${INTERNAL_NAME_MARK}|${POINT_MARK}\\d+${POINT_MARK}|#(\\w+):iteration`, "gu");
/** Casi ningún texto lleva marcas: esto lo descarta sin sustituir nada. */
const MARKED = new RegExp(`[${INTERNAL_NAME_MARK}${POINT_MARK}#]`, "u");
const UNKNOWN_VALUE = new RegExp(`${POINT_MARK}\\d+${POINT_MARK}$`, "u");
const POINTS = new RegExp(`${POINT_MARK}\\d+${POINT_MARK}`, "gu");
const LAST_POINT = new RegExp(`${POINT_MARK}(\\d+)${POINT_MARK}$`, "u");

/** El texto como lo ve el usuario. La vuelta de un ciclo sobre `i` es `i'`. */
export function withoutInternalMark(text) {
    return typeof text === "string" && MARKED.test(text)
        ? text.replace(MARKS, (_, variable) => variable == null ? "" : `${variable}'`)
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

/**
 * Lo mismo para el valor que da una llamada: dos veces `Aleatorio(1, 6)` no es dos veces
 * el mismo número. Conserva a qué función se llama y, si el valor viene de dentro de
 * otra, los puntos por los que pasó.
 */
export function calledValueName(name, point) {
    return name + POINT_MARK + point + POINT_MARK;
}

/** La función a la que se llamó, o la variable, sin el punto donde nace su valor. */
export function calledFunctionName(name) {
    return name.replace(POINTS, "");
}

const READ_VALUE = INTERNAL_NAME_MARK.repeat(2);

/**
 * Lo mismo para un dato de la memoria, que sólo se conoce por cómo se lee en el
 * programa: `v.cantidad`, `*p`.
 */
export function readValueName(text, point) {
    return READ_VALUE + unknownValueName(text, point);
}

export function isReadValueName(name) {
    return name.startsWith(READ_VALUE);
}

const CHOICE = `${INTERNAL_NAME_MARK}.`;

/** La función que llama a uno de los métodos con ese nombre, sin que se sepa a cuál. No es del programa. */
export function methodChoiceName(method) {
    return CHOICE + method;
}

export function isMethodChoice(name) {
    return name.startsWith(CHOICE);
}

/** Separa el nombre de una función del de las que recibe. Ningún nombre del programa lo lleva. */
const RECEIVING = "·";

/** La función que es otra cuando recibe unas funciones, como `Mapear` con `Doble`. No es del programa. */
export function receivingFunctionName(name, received) {
    return [INTERNAL_NAME_MARK + name, ...received].join(RECEIVING);
}

/** Cuántas funciones lleva una dentro de otra, como la que recibe una que ya recibió otra. */
export const receivedDepth = name => name.split(RECEIVING).length - 1;

/** La función del programa o de la biblioteca de la que es una versión, o null. */
export function receivingFunction(name) {
    const end = name.indexOf(RECEIVING);

    return end === -1 ? null : name.slice(INTERNAL_NAME_MARK.length, end);
}

/** Si una función la añade el análisis y no es ninguna de las que se ven en el programa. */
export function isAddedFunction(name) {
    return isMethodChoice(name) || name.includes(RECEIVING);
}

/** Cómo se presenta el nombre de una función. */
export function presentedFunctionName(name) {
    if (isMethodChoice(name)) { return `${name.slice(CHOICE.length)}, según la estructura`; }

    const [own, ...received] = name.split(RECEIVING);

    return received.length === 0 ? name : `${own} con ${received.join(" y ")}`;
}

/** Dónde nace un valor desconocido, en la función que lo usa. */
export function originOf(name) {
    const position = Math.floor(Number(LAST_POINT.exec(name)?.[1] ?? 0) / 10);

    return { line: Math.floor(position / 10000), column: position % 10000 };
}

/** Si un texto nombra algún valor desconocido. */
export const mentionsUnknownValue = text => text.includes(POINT_MARK);

export function isUnknownValueName(name) {
    return UNKNOWN_VALUE.test(name);
}

const TURN = /^#(.+):iteration'*$/u;

/**
 * Número de vuelta de un ciclo sobre `variable`: el índice de las sumatorias sobre
 * sus vueltas. No puede coincidir con un nombre del programa.
 */
export function turnName(variable) {
    return `#${variable}:iteration`;
}

/** La variable del ciclo cuyas vueltas cuenta ese nombre, o `null` si no es uno. */
export function turnVariable(name) {
    return TURN.exec(name)?.[1] ?? null;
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
