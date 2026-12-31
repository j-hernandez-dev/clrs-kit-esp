import { LanguageError } from "./LanguageError.js";

const PHASE_TITLES = Object.freeze({
    "ast-visitor": "Error interno del compilador",
    cost: "Error de análisis",
    diagram: "Error de diagrama",
    application: "Error de aplicación"
});

/** Un error, para la persona: qué pasó, dónde y los detalles que tenga. */
export function formatLanguageError(error) {
    if (!(error instanceof LanguageError)) {
        return "[Error interno] Ocurrió un error interno inesperado.";
    }

    // Los detalles de un error de la extensión no le dicen nada a quien la usa.
    const details = error.audience === "developer" ? [] : error.diagnostics;

    return [
        `[${PHASE_TITLES[error.phase] ?? "Error interno"}] ${getPublicMessage(error)}`,
        ...(error.location?.startLine == null ? [] : [formatLocation(error.location)]),
        ...details.flatMap(({ message, location }) => [
            `- ${message}`,
            ...(location?.startLine == null ? [] : [`  ${formatLocation(location)}`])
        ])
    ].join("\n");
}

/**
 * Un problema de un programa, como los que recibe una vista.
 *
 * @param {{ message: string, location?: any }} diagnostic
 */
export function formatDiagnostic({ message, location }) {
    return [message, ...(location?.startLine == null ? [] : [formatLocation(location)])].join("\n");
}

/** Lo que hace falta para corregirlo: el mensaje original, la pila y las causas. */
export function formatDeveloperError(error) {
    const lines = [
        `[developer][${error?.phase ?? "internal"}][${error?.code ?? "UNCLASSIFIED"}]`,
        `${error?.name ?? "Error"}: ${error?.technicalMessage ?? error?.message ?? String(error)}`
    ];

    if (error?.stack) {
        lines.push("", error.stack);
    }

    for (let cause = error?.cause; cause != null; cause = cause.cause) {
        lines.push("", "Caused by:", cause.stack ?? cause.message ?? String(cause));
    }

    return lines.join("\n");
}

export function shouldLogDeveloperError(error) {
    return error?.audience === "developer" || error?.cause != null;
}

export function getPublicMessage(error) {
    return error instanceof LanguageError ? error.publicMessage : "Ocurrió un error interno inesperado.";
}

/**
 * «Línea 3, columna 5». Si es de otro archivo que `rootSourceId`, también su nombre: el que da `sourceName` o, si no lo da, su ruta.
 *
 * @param {{ startLine: number, startColumn?: number|null, sourceId?: string|null }} location
 * @param {{ rootSourceId?: string|null, sourceName?: (sourceId: string) => string|null|undefined }} [options]
 */
export function formatLocation({ startLine, startColumn = null, sourceId = null }, { rootSourceId = null, sourceName } = {}) {
    const position = `ínea ${startLine}${startColumn === null ? "" : `, columna ${startColumn}`}`;

    return sourceId === null || sourceId === rootSourceId
        ? `L${position}`
        : `Archivo ${sourceName?.(sourceId) ?? sourceId}, l${position}`;
}
