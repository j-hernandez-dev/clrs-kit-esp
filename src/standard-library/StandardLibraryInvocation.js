import { CLRS_STANDARD_LIBRARY_NAMES } from "./StandardLibraryCatalog.js";
import { StandardFunctionName as S, TestingFunctionName as T } from "./LibraryNames.js";

// El runtime histórico usa async también en operaciones que no suspenden.
// Promedio/Varianza conservan por ahora sus implementaciones asíncronas existentes.
const ASYNC_IMPLEMENTATIONS = new Set([
    S.READ_FILE, S.FILE_EXISTS, S.FILE_SIZE, S.CREATE_FILE,
    S.WRITE_FILE, S.DELETE_FILE, S.MEAN, S.VARIANCE,
    // Espera a la función que recibe, que puede suspender.
    T.ASSERT_ERROR
]);
export const SYNCHRONOUS_STANDARD_FUNCTIONS = Object.freeze(
    [...CLRS_STANDARD_LIBRARY_NAMES, ...Object.values(T)].filter(name => !ASYNC_IMPLEMENTATIONS.has(name))
);

export function canInvokeStandardSynchronously(name) {
    return SYNCHRONOUS_STANDARD_FUNCTIONS.includes(name);
}
