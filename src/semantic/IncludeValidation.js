import { includePathProblem, isLibraryPath } from "../ast/core/IncludeNode.js";
import { isLibraryModule } from "../standard-library/LibraryNames.js";

/**
 * Motivo por el que lo escrito en `incluir` no es válido, o null: una ruta
 * mal formada o una biblioteca que no existe. No consulta el disco.
 *
 * @param {string} path
 * @returns {ReturnType<typeof includePathProblem>|"library"}
 */
export function includeProblem(path) {
    return isLibraryPath(path) && !isLibraryModule(path)
        ? "library"
        : includePathProblem(path);
}
