import { MemoryFunctionName as M } from "../../standard-library/LibraryNames.js";
import { INTERNAL_NAME_MARK } from "../algebra/InternalNameMark.js";

/**
 * Cómo ve el motor de costos lo que hay en la memoria de `clrs.lib.mem`: ver `MemoryProgram.js`.
 * Ninguno es un nombre de CLRS.
 */
export const MemoryName = Object.freeze({
    /** Un arreglo del que nunca se sabe qué contiene. Leer `*p` es leer una posición suya. */
    CONTENTS: `${INTERNAL_NAME_MARK}memoria`,
    /** Otro donde se guarda lo que no tiene nombre. Nadie lo lee. */
    STORED: `${INTERNAL_NAME_MARK}memoria escrita`,
    /** Una llamada que puede cambiar los bloques a los que llevan sus argumentos, sin costo propio. */
    WRITE: `${INTERNAL_NAME_MARK}escribir en la memoria`,
    /** Una llamada que libera bloques sin que el programa lo pida. */
    RELEASE: `${INTERNAL_NAME_MARK}liberar`
});

const CALLS = new Set([...Object.values(M), MemoryName.WRITE, MemoryName.RELEASE]);
const NEW_BLOCK = new Set([M.RESERVE, M.RESERVE_ZEROED, M.RESERVE_ALIGNED, M.RESERVE_OWNED, M.RESERVE_SHARED, M.CLONE]);
const SAME_BLOCK = new Set([M.LEND, M.LEND_MUTABLE, M.TRANSFER, M.SHARE, M.WEAKEN]);

/** Los arreglos de CLRS no están en esta memoria: ninguna de sus funciones cambia cuánto mide uno. */
export const isMemoryCall = name => CALLS.has(name);

/** Con los que se representa la memoria: no son variables del programa. */
export const isMemoryArray = name => name === MemoryName.CONTENTS || name === MemoryName.STORED;

/** Las que dan un puntero a un bloque que nadie más conoce. */
export const givesNewBlock = name => NEW_BLOCK.has(name);

/** Las que dan otro puntero al bloque que reciben. */
export const givesSameBlock = name => SAME_BLOCK.has(name);
