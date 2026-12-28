import { CLRS_STANDARD_LIBRARY_NAMES } from "./StandardLibraryCatalog.js";
import { MemoryFunctionName as M, StandardFunctionName as S, TestingFunctionName as T } from "./LibraryNames.js";

const FILE_FUNCTIONS = [
    S.READ_FILE, S.FILE_EXISTS, S.FILE_SIZE, S.CREATE_FILE,
    S.WRITE_FILE, S.DELETE_FILE
];
const ASYNC_IMPLEMENTATIONS = new Set([
    // Esperan al disco.
    ...FILE_FUNCTIONS,
    // Espera a la función que recibe, que puede suspender.
    T.ASSERT_ERROR
]);
const WITH_EFFECTS = new Set([
    ...FILE_FUNCTIONS,
    S.RANDOM,
    S.APPEND, S.REMOVE, S.INSERT, S.SORT, S.REVERSE,
    S.THROW_ERROR
]);

/** Las que sólo calculan: evaluarlas al depurar no cambia nada del programa. */
export const PURE_STANDARD_FUNCTIONS = Object.freeze(
    CLRS_STANDARD_LIBRARY_NAMES.filter(name => !WITH_EFFECTS.has(name))
);
/** Lo mismo de `clrs.lib.mem`: miran la memoria sin cambiarla. */
export const PURE_MEMORY_FUNCTIONS = Object.freeze([
    M.SIZE, M.COMPARE, M.FIND, M.IN_USE, M.PEAK, M.COUNT_OWNERS, M.IS_ALIVE
]);
export const SYNCHRONOUS_STANDARD_FUNCTIONS = Object.freeze(
    [...CLRS_STANDARD_LIBRARY_NAMES, ...Object.values(T), ...Object.values(M)].filter(name => !ASYNC_IMPLEMENTATIONS.has(name))
);

export function canInvokeStandardSynchronously(name) {
    return SYNCHRONOUS_STANDARD_FUNCTIONS.includes(name);
}
