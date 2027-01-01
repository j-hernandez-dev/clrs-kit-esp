import { StandardFunctionName as S } from "./LibraryNames.js";

/**
 * Qué hace con un arreglo cada función de la biblioteca estándar. Quien sigue los arreglos de un programa lo pregunta aquí: así una
 * función nueva no se olvida en ningún sitio.
 */

/** Cambian cuánto mide el que reciben. */
export const RESIZING = new Set([S.APPEND, S.INSERT, S.REMOVE, S.TAKE_LAST, S.FILL]);

/** Cambian de sitio sus elementos, y ninguno deja de estar. */
export const MOVING = new Set([S.SORT, S.REVERSE]);

/** Cambian el que reciben. */
export const CHANGING = new Set([...RESIZING, ...MOVING]);

/** Lo miran sin cambiarlo, y lo que devuelven no es parte de él. */
export const READING = new Set([S.LENGTH, S.INDEX_OF, S.LAST_INDEX_OF, S.BINARY_SEARCH, S.CONTAINS, S.COPY, S.JOIN]);

/** Devuelven el mismo que reciben. */
export const GIVING_SAME = new Set([S.APPEND, S.INSERT, S.REMOVE, S.FILL, S.SORT, S.REVERSE]);

/** Llaman con cada elemento a la función que reciben: cuestan lo que cueste ella, que además puede cambiar cualquier arreglo. */
export const CALLING = new Set([S.MAP, S.FILTER, S.REDUCE, S.ANY, S.ALL, S.INDEX_WHERE]);

/** Cuál de los argumentos de una función de la biblioteca es otra a la que llama. Nada, si no llama a ninguna. */
export const receivedArgument = name => CALLING.has(name) ? 1 : name === S.TRY ? 0 : null;

/** Devuelven uno de sus elementos, que puede ser otro arreglo. */
export const GIVING_ELEMENT = new Set([S.LAST, S.TAKE_LAST]);

/** Guardan un valor en él: qué argumento es. */
export const STORED_ARGUMENT = new Map([[S.APPEND, 1], [S.INSERT, 2], [S.FILL, 1]]);
