export const LanguageDiagnosticSeverity =
    Object.freeze({
        ERROR: "error",
        WARNING: "warning",
        INFORMATION: "information",
        HINT: "hint"
    });

/**
 * Normaliza los diagnósticos internos sin introducir dependencias de VS Code.
 *
 * @param {import("../../errors/LanguageError.js").LanguageError} error
 * @returns {ReadonlyArray<object>}
 */
export function createLanguageDiagnostics(
    error
) {
    const sourceDiagnostics =
        error.diagnostics?.length > 0
            ? error.diagnostics
            : [{
                message:
                    error.publicMessage,
                location:
                    error.location
            }];

    return Object.freeze(
        sourceDiagnostics.map(
            diagnostic =>
                Object.freeze({
                    code:
                        diagnostic.code ??
                        error.code ??
                        "CLRS_LANGUAGE_ERROR",
                    message:
                        diagnostic.message ??
                        error.publicMessage,
                    phase:
                        diagnostic.phase ??
                        error.phase ??
                        "frontend",
                    severity:
                        diagnostic.severity ??
                        LanguageDiagnosticSeverity
                            .ERROR,
                    location:
                        freezeLocation(
                            diagnostic.location ??
                            error.location
                        ),
                    ...(diagnostic.data == null
                        ? {}
                        : { data: Object.freeze({ ...diagnostic.data }) }),
                    // Ubicaciones en otros archivos, como el error real dentro
                    // de un archivo incluido.
                    ...(diagnostic.related == null || diagnostic.related.length === 0
                        ? {}
                        : {
                            related: Object.freeze(
                                diagnostic.related.map(item => Object.freeze({
                                    message: item.message,
                                    location: freezeLocation(item.location)
                                }))
                            )
                        })
                })
        )
    );
}

function freezeLocation(location) {
    if (location == null) {
        return null;
    }

    return Object.freeze({
        startLine:
            finiteOrNull(
                location.startLine
            ),
        startColumn:
            finiteOrNull(
                location.startColumn
            ),
        endLine:
            finiteOrNull(
                location.endLine
            ),
        endColumn:
            finiteOrNull(
                location.endColumn
            ),
        ...(
            location.sourceId == null
                ? {}
                : { sourceId: location.sourceId }
        )
    });
}

function finiteOrNull(value) {
    return Number.isFinite(value)
        ? value
        : null;
}
