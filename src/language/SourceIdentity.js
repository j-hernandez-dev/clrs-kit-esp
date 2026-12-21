import { LanguageError } from "../errors/LanguageError.js";
import { FrontendInputError } from "../errors/FrontendErrors.js";

/**
 * Identidad del archivo de origen de un análisis.
 *
 * Un programa puede reunir varios archivos; cada ubicación del AST y de los
 * errores lleva entonces `sourceId`, una cadena opaca que asigna quien
 * resuelve las fuentes. Sin identificador, las ubicaciones no cambian.
 */

/**
 * Lee `options.sourceId`: devuelve null si no se indicó y rechaza los valores
 * que no son cadenas con contenido.
 *
 * @param {{ sourceId?: unknown }|undefined|null} options
 * @returns {string|null}
 */
export function readSourceId(options) {
    const sourceId = options?.sourceId;

    if (sourceId == null) {
        return null;
    }

    if (
        typeof sourceId !== "string" ||
        sourceId.trim() === ""
    ) {
        throw new FrontendInputError(
            "El identificador del archivo de origen debe ser una cadena no vacía."
        );
    }

    return sourceId;
}

/**
 * Agrega `sourceId` a cada ubicación del AST. Las ubicaciones pertenecen al
 * árbol recién construido, así que se completan en su lugar.
 *
 * @template T
 * @param {T} ast
 * @param {string|null} sourceId
 * @returns {T}
 */
export function assignASTSource(ast, sourceId) {
    if (sourceId == null) {
        return ast;
    }

    const visited = new Set();
    const pending = [ast];

    while (pending.length > 0) {
        const value = pending.pop();

        if (
            value == null ||
            typeof value !== "object" ||
            visited.has(value)
        ) {
            continue;
        }

        visited.add(value);

        if (Array.isArray(value)) {
            pending.push(...value);
            continue;
        }

        for (const [key, child] of Object.entries(value)) {
            if (key === "location") {
                stampLocation(child, sourceId);
                continue;
            }

            if (child != null && typeof child === "object") {
                pending.push(child);
            }
        }
    }

    return ast;
}

/**
 * Asocia un error del frontend con su archivo. Las ubicaciones del error se
 * reemplazan por copias con `sourceId`; las que ya tienen archivo se conservan.
 *
 * @template T
 * @param {T} error
 * @param {string|null} sourceId
 * @returns {T}
 */
export function assignErrorSource(error, sourceId) {
    if (
        sourceId == null ||
        !(error instanceof LanguageError)
    ) {
        return error;
    }

    error.location = withSource(error.location, sourceId);
    error.diagnostics = (error.diagnostics ?? []).map(
        diagnostic =>
            diagnostic?.location == null
                ? diagnostic
                : {
                    ...diagnostic,
                    location: withSource(
                        diagnostic.location,
                        sourceId
                    )
                }
    );

    if (error.sourceId == null) {
        error.sourceId = sourceId;
    }

    return error;
}

function stampLocation(location, sourceId) {
    if (
        location != null &&
        typeof location === "object" &&
        !Array.isArray(location) &&
        location.sourceId == null
    ) {
        location.sourceId = sourceId;
    }
}

function withSource(location, sourceId) {
    if (
        location == null ||
        typeof location !== "object" ||
        location.sourceId != null
    ) {
        return location;
    }

    return {
        ...location,
        sourceId
    };
}
