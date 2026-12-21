import { LanguageError } from "./LanguageError.js";

/**
 * Error al enlazar los archivos de un programa: un archivo incluido que no
 * existe, que se repite en la cabecera, que forma un ciclo o que tiene sus
 * propios errores.
 *
 * Su ubicación está siempre en el archivo que se analiza: un problema de un
 * archivo incluido se muestra en la línea `incluir` por la que se llegó a él
 * y su ubicación real viaja en `related`.
 */
export class IncludeError extends LanguageError {

    /**
     * @param {string} message
     * @param {any} location
     * @param {{
     *   code: string,
     *   data?: object|null,
     *   related?: ReadonlyArray<{ message: string, location: any }>,
     *   diagnostics?: any[],
     *   cause?: any
     * }} options
     */
    constructor(message, location, options) {
        const code = options.code;
        const related = Object.freeze([...(options.related ?? [])]);

        super(message, "IncludeError", location, {
            cause: options.cause,
            phase: "link",
            code,
            diagnostics:
                options.diagnostics ??
                [{
                    code,
                    message,
                    location,
                    ...(options.data == null ? {} : { data: options.data }),
                    ...(related.length === 0 ? {} : { related })
                }]
        });
    }

    /**
     * Un archivo incluido que no existe.
     *
     * @param {any} pathNode literal con la ruta escrita
     * @param {string} resolvedPath ruta que se buscó
     */
    static notFound(pathNode, resolvedPath) {
        return new IncludeError(
            `No se encontró el archivo «${pathNode.value}».`,
            pathNode.location,
            {
                code: "CLRS_INCLUDE_NOT_FOUND",
                data: { kind: "include", reason: "not-found", path: pathNode.value, resolvedPath }
            }
        );
    }

    /** Un documento sin guardar no tiene carpeta desde la que resolver rutas. */
    static unsaved(pathNode) {
        return new IncludeError(
            "Para usar «incluir», guarda primero el archivo: las rutas de los archivos incluidos se calculan desde su carpeta.",
            pathNode.location,
            {
                code: "CLRS_INCLUDE_UNSAVED",
                data: { kind: "include", reason: "unsaved", path: pathNode.value }
            }
        );
    }

    /** El entorno no puede leer los archivos incluidos. */
    static unavailable(pathNode) {
        return new IncludeError(
            "No se pueden leer los archivos incluidos en este entorno.",
            pathNode.location,
            {
                code: "CLRS_INCLUDE_UNAVAILABLE",
                data: { kind: "include", reason: "unavailable", path: pathNode.value }
            }
        );
    }

    static unreadable(pathNode, sourceId, cause) {
        return new IncludeError(
            `No se pudo leer el archivo «${pathNode.value}».`,
            pathNode.location,
            {
                code: "CLRS_INCLUDE_UNREADABLE",
                data: { kind: "include", reason: "unreadable", path: pathNode.value, sourceId },
                cause
            }
        );
    }

    /**
     * El mismo archivo aparece dos veces en una cabecera.
     *
     * @param {any} pathNode ruta de la segunda inclusión
     * @param {any} firstPathNode ruta de la primera
     */
    static duplicate(pathNode, firstPathNode, sourceId) {
        const line = firstPathNode.location?.startLine;
        const written = firstPathNode.value === pathNode.value
            ? ""
            : ` como «${firstPathNode.value}»`;

        return new IncludeError(
            `El archivo «${pathNode.value}» ya se incluyó${written} en la línea ${line} de la cabecera.`,
            pathNode.location,
            {
                code: "CLRS_INCLUDE_DUPLICATE",
                data: { kind: "include", reason: "duplicate", path: pathNode.value, sourceId, firstLine: line }
            }
        );
    }

    /**
     * Inclusión que cierra un ciclo.
     *
     * @param {any} pathNode ruta que vuelve a un archivo en curso
     * @param {ReadonlyArray<string>} chain nombres desde el archivo repetido
     */
    static cycle(pathNode, chain, sourceIds) {
        const message = chain.length <= 2
            ? `El archivo «${pathNode.value}» se incluye a sí mismo.`
            : `Inclusión circular: ${chain.join(" → ")}.`;

        return new IncludeError(
            message,
            pathNode.location,
            {
                code: "CLRS_INCLUDE_CYCLE",
                data: { kind: "include", reason: "cycle", path: pathNode.value, cycle: [...sourceIds] }
            }
        );
    }

    /**
     * Problemas de un archivo incluido, presentados en la línea `incluir` del
     * archivo analizado.
     *
     * @param {any} pathNode ruta en el archivo analizado
     * @param {ReadonlyArray<LanguageError>} errors errores en sus ubicaciones reales
     */
    static inIncludedFile(pathNode, errors, sourceId) {
        const related = errors.flatMap(error =>
            (error.diagnostics?.length > 0 ? error.diagnostics : [error])
                .map(diagnostic => ({
                    message: diagnostic.message ?? error.message,
                    location: diagnostic.location ?? error.location ?? null
                }))
        );
        const message = related.length === 1
            ? `En el archivo incluido «${pathNode.value}»: ${related[0].message}`
            : `El archivo incluido «${pathNode.value}» tiene ${related.length} errores.`;

        const error = new IncludeError(
            message,
            pathNode.location,
            {
                code: "CLRS_INCLUDE_FAILED",
                data: {
                    kind: "include",
                    reason: "included-file",
                    path: pathNode.value,
                    sourceId,
                    codes: errors.map(item => item.code)
                },
                related
            }
        );

        return error;
    }

    /** Reúne varios errores de enlace en uno, como `SemanticError.aggregate`. */
    static aggregate(errors) {
        if (errors.length === 1) {
            return errors[0];
        }

        const diagnostics = errors.flatMap(error => error.diagnostics);

        return new IncludeError(
            `Se encontraron ${diagnostics.length} errores al incluir archivos.`,
            diagnostics[0]?.location ?? null,
            {
                code: "CLRS_INCLUDE_ERRORS",
                diagnostics
            }
        );
    }
}
