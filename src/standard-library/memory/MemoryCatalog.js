import { MemoryFunctionName as M } from "../LibraryNames.js";
import { StandardLibraryCost, StandardLibraryReturnType } from "../StandardLibraryCatalog.js";

const { VOID, NUMBER, BOOLEAN, POINTER } = StandardLibraryReturnType;
const { CONSTANT, LINEAR_K, LINEAR_N } = StandardLibraryCost;
const define = (returnType, cost = CONSTANT) => Object.freeze({ returnType, cost });

/**
 * Qué devuelve y cuánto cuesta cada función de `clrs.lib.mem`. `k` es la `cantidad` que reciben y `n`, el tamaño del bloque. Reservar
 * no recorre los elementos, y buscarle sitio al bloque se cuenta como un paso.
 */
export const MEMORY_FUNCTIONS = Object.freeze({
    [M.RESERVE]: define(POINTER),
    [M.RESERVE_ZEROED]: define(POINTER, LINEAR_K),
    [M.RESERVE_ALIGNED]: define(POINTER),
    [M.RESIZE]: define(POINTER, LINEAR_K),
    [M.RELEASE]: define(VOID),
    [M.ADDRESS]: define(POINTER),
    [M.SIZE]: define(NUMBER),
    [M.ALIGNMENT]: define(NUMBER),
    [M.OFFSET]: define(NUMBER),
    [M.COPY]: define(VOID, LINEAR_K),
    [M.MOVE]: define(VOID, LINEAR_K),
    [M.FILL]: define(VOID, LINEAR_K),
    [M.COMPARE]: define(NUMBER, LINEAR_K),
    [M.FIND]: define(POINTER, LINEAR_K),
    [M.RESERVE_OWNED]: define(POINTER),
    [M.TRANSFER]: define(POINTER),
    [M.CLONE]: define(POINTER, LINEAR_N),
    [M.LEND]: define(POINTER),
    [M.LEND_MUTABLE]: define(POINTER),
    [M.END_LOAN]: define(VOID),
    [M.RESERVE_SHARED]: define(POINTER),
    [M.SHARE]: define(POINTER),
    [M.COUNT_OWNERS]: define(NUMBER),
    [M.WEAKEN]: define(POINTER),
    [M.IS_ALIVE]: define(BOOLEAN),
    [M.IN_USE]: define(NUMBER),
    [M.PEAK]: define(NUMBER)
});

/** Cuál de los argumentos de una función es la cantidad de elementos, si su costo depende de ella. */
export const COUNT_ARGUMENT = Object.freeze({
    [M.RESERVE_ZEROED]: 1,
    [M.RESIZE]: 1,
    [M.COPY]: 2,
    [M.MOVE]: 2,
    [M.FILL]: 2,
    [M.COMPARE]: 2,
    [M.FIND]: 2
});
