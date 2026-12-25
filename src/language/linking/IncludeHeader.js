import { maskComments } from "../SourceComments.js";
import {
    normalizeSourcePath,
    relativeSourcePath,
    resolveIncludeTarget,
    sourceDirectory,
    sourcePathKey,
    sourceRoot
} from "./SourcePaths.js";
import { includePathProblem, isLibraryPath } from "../../ast/core/IncludeNode.js";
import { isLibraryModule } from "../../standard-library/LibraryNames.js";

// La misma forma que reconocen el lexer y el parser para una inclusión.
const INCLUDE_STATEMENT = /incluir[^\S\r\n]*"((?:[^"\\\r\n]|\\[^\r\n])*)"/uy;

/**
 * Lee la cabecera de inclusiones directamente del texto. Sirve cuando el
 * resto del archivo tiene errores y no hay AST: la cabecera se puede mostrar
 * y corregir de todos modos. Los desplazamientos son del texto recibido y
 * `endOffset` es exclusivo.
 *
 * @param {string} sourceCode
 * @returns {ReadonlyArray<{ path: string, startOffset: number, endOffset: number }>}
 */
export function scanIncludeHeader(sourceCode) {
    // Los comentarios pasan a ser espacios, sin mover las posiciones.
    const source = maskComments(sourceCode);
    const includes = [];
    let offset = skipSpace(source, 0);

    for (;;) {
        INCLUDE_STATEMENT.lastIndex = offset;

        const match = INCLUDE_STATEMENT.exec(source);

        if (match == null) {
            return Object.freeze(includes);
        }

        const endOffset = offset + match[0].length;

        includes.push(Object.freeze({
            path: match[1],
            startOffset: offset,
            endOffset
        }));
        offset = skipSpace(source, endOffset);
    }
}

/**
 * Los textos de un documento y de los archivos que incluye, también a través
 * de otros; el documento va primero. Solo lee las cabeceras, así que también
 * responde mientras se escribe y el documento tiene errores de sintaxis.
 *
 * `id` es la identidad del archivo, o null si el documento no está guardado;
 * `name`, la ruta respecto de la carpeta del documento, o null para él.
 * Sin ruta o sin resolutor, los archivos incluidos no se pueden consultar.
 *
 * @param {string} sourceCode
 * @param {{ sourcePath?: string|null, resolver?: import("./SourceResolver.js").SourceResolver|null }} [options]
 * @returns {Array<{ id: string|null, name: string|null, sourceCode: string }>}
 */
export function scanVisibleSources(sourceCode, { sourcePath = null, resolver = null } = {}) {
    const rootId = resolver == null || sourcePath == null
        ? null
        : canonicalSource(resolver, sourcePath);
    const sources = [{ id: rootId, name: null, sourceCode }];

    if (rootId == null) {
        return sources;
    }

    const visited = new Set([rootId]);

    // La lista crece mientras se recorre.
    for (const { id, sourceCode: text } of sources) {
        for (const { path } of scanIncludeHeader(text)) {
            const target = isFilePath(path)
                ? resolver.canonicalize(resolveIncludeTarget(id, path))
                : null;

            if (target == null || visited.has(target)) {
                continue;
            }

            visited.add(target);

            try {
                sources.push({
                    id: target,
                    name: relativeSourcePath(sourceDirectory(rootId), target),
                    sourceCode: resolver.read(target)
                });
            } catch {
                // El análisis ya informa que el archivo no se puede leer.
            }
        }
    }

    return sources;
}

/**
 * Bibliotecas cuyas funciones ve un documento: las que incluye y las que
 * incluyen sus archivos (ver `scanVisibleSources`).
 *
 * @param {string} sourceCode
 * @param {Parameters<typeof scanVisibleSources>[1]} [options]
 * @returns {Set<string>}
 */
export function scanVisibleLibraries(sourceCode, options) {
    return new Set(
        scanVisibleSources(sourceCode, options)
            .flatMap(source => scanIncludeHeader(source.sourceCode))
            .map(include => include.path)
            .filter(isLibraryModule)
    );
}

/**
 * Archivo que nombra una ruta de `incluir` escrita en `documentPath`, o null
 * si es una biblioteca, la ruta está mal escrita o el archivo no existe.
 *
 * @param {import("./SourceResolver.js").SourceResolver} resolver
 * @param {string} documentPath
 * @param {string} specifier
 */
export function resolveIncludedSource(resolver, documentPath, specifier) {
    const documentId = canonicalSource(resolver, documentPath);

    return documentId == null || !isFilePath(specifier)
        ? null
        : resolver.canonicalize(resolveIncludeTarget(documentId, specifier));
}

/**
 * Indica si el archivo `documentId` existe y su cabecera nombra a `targetId`.
 * El destino puede haber desaparecido: la línea sigue nombrándolo.
 *
 * @param {import("./SourceResolver.js").SourceResolver|null} resolver
 * @param {string|null} documentId
 * @param {string|null} targetId
 */
export function includesSource(resolver, documentId, targetId) {
    if (resolver == null || documentId == null || targetId == null || resolver.canonicalize(documentId) == null) {
        return false;
    }

    let source;

    try {
        source = resolver.read(documentId);
    } catch {
        return false;
    }

    return scanIncludeHeader(source).some(({ path }) => {
        if (!isFilePath(path)) {
            return false;
        }

        const target = resolveIncludeTarget(documentId, path);

        return sourcePathKey(resolver.canonicalize(target) ?? target) === sourcePathKey(targetId);
    });
}

/**
 * Ruta relativa con la que `documentPath` incluye a `targetPath`: siempre
 * empieza con «./» o «../».
 *
 * @param {import("./SourceResolver.js").SourceResolver} resolver
 * @param {string} documentPath
 * @param {string} targetPath
 * @returns {{ specifier: string, sourceId: string }|{ problem: "missing"|"self"|"drive"|"path" }}
 */
export function createIncludeSpecifier(resolver, documentPath, targetPath) {
    const documentId = canonicalSource(resolver, documentPath);
    const normalizedTarget = normalizeSourcePath(targetPath);

    if (documentId == null || normalizedTarget == null) {
        // Una ruta de red («//servidor») no pertenece a ninguna unidad.
        return { problem: "drive" };
    }

    if (sourceRoot(documentId) !== sourceRoot(normalizedTarget)) {
        return { problem: "drive" };
    }

    const sourceId = resolver.canonicalize(normalizedTarget);

    if (sourceId == null) {
        return { problem: "missing" };
    }

    if (sourceId === documentId) {
        return { problem: "self" };
    }

    if (sourceRoot(documentId) !== sourceRoot(sourceId)) {
        return { problem: "drive" };
    }

    const relative = relativeSourcePath(sourceDirectory(documentId), sourceId);
    const specifier = relative.startsWith("../") ? relative : `./${relative}`;

    return includePathProblem(specifier) != null || specifier.includes("\"")
        ? { problem: "path" }
        : { specifier, sourceId };
}

/**
 * Identidad de un documento a partir de su ruta en disco, o null si no la
 * tiene (por ejemplo, sin guardar).
 *
 * @param {import("./SourceResolver.js").SourceResolver} resolver
 * @param {string} path
 */
export function canonicalSource(resolver, path) {
    const normalized = normalizeSourcePath(path);

    return normalized == null
        ? null
        : resolver.canonicalize(normalized) ?? normalized;
}

function isFilePath(path) {
    return !isLibraryPath(path) && includePathProblem(path) == null;
}

function skipSpace(source, offset) {
    let index = offset;

    while (index < source.length && /\s/u.test(source[index])) {
        index += 1;
    }

    return index;
}
