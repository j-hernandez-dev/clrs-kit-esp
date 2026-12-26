import { StandardFunctionName as S } from "../../standard-library/LibraryNames.js";

/**
 * Operaciones y medidas que el motor escribe como llamadas y no son de la
 * biblioteca. Una función del programa con uno de estos nombres no las designa:
 * el motor la recibe marcada (ver `FunctionNameIsolation.js`).
 */
export const InternalCall = Object.freeze({
    FLOOR: "floor",
    CEILING: "ceil",
    /** Valor de una variable al salir de un ciclo (`ExitValueElimination.js`). */
    EXIT_VALUE: "salida",
    /** Medidas de matrices (`StructuralSize.js`). */
    ROW_WIDTH: "anchoFila",
    CELL_COUNT: "celdas",
    ROW_LENGTHS: "longitudesFilas"
});

const NAMES = new Set(Object.values(InternalCall));
const ROUNDINGS = new Set([S.FLOOR, InternalCall.FLOOR, InternalCall.CEILING]);

export function isInternalCall(name) {
    return NAMES.has(name);
}

/** Piso o techo: cambian el valor en menos de una unidad. */
export function isFloorOrCeiling(name) {
    return ROUNDINGS.has(name);
}
