import {
    formatDiagnostic
} from "../../../src/api/shared/diagnostics.js";

export default function DiagramDiagnostics({
    status,
    errors = [],
    semanticDiagnostics = []
}) {
    const blockingErrors = status === "error"
        ? errors
        : [];

    if (
        blockingErrors.length === 0 &&
        semanticDiagnostics.length === 0
    ) {
        return null;
    }

    return (
        <aside
            className="diagram-diagnostics"
            role={
                blockingErrors.length > 0
                    ? "alert"
                    : "status"
            }
            aria-live="polite"
        >
            {blockingErrors.length > 0 && (
                <section>
                    <strong>
                        No se pudo actualizar el diagrama
                    </strong>

                    {blockingErrors.map(
                        (error, index) => (
                            <pre
                                key={`${error.code}-${index}`}
                            >
                                {formatDiagnostic(
                                    error,
                                    "Error de diagrama"
                                )}
                            </pre>
                        )
                    )}
                </section>
            )}

            {semanticDiagnostics.length > 0 && (
                <section>
                    <strong>
                        Problemas detectados
                    </strong>

                    {semanticDiagnostics.map(
                        (diagnostic, index) => (
                            <pre
                                key={`${diagnostic.code}-${index}`}
                            >
                                {formatDiagnostic(
                                    diagnostic
                                )}
                            </pre>
                        )
                    )}
                </section>
            )}
        </aside>
    );
}
