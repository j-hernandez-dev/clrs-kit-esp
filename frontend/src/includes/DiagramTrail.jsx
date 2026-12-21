/**
 * Ruta de migas: cómo se llegó al archivo del diagrama y cómo volver. Con un
 * solo archivo no hay por dónde volver y no se muestra.
 */
export default function DiagramTrail({
    trail,
    onOpenStep
}) {
    if (trail.length < 2) {
        return null;
    }

    return (
        <nav
            className="diagram-trail"
            aria-label="Ruta de archivos"
        >
            <ol>
                {trail.map((entry, index) => (
                    <li key={entry.step}>
                        {index < trail.length - 1 ? (
                            <>
                                <button
                                    type="button"
                                    title={`Volver a ${entry.path}`}
                                    onClick={() =>
                                        onOpenStep(entry.step)
                                    }
                                >
                                    {entry.name}
                                </button>
                                <span
                                    className="diagram-trail-separator"
                                    aria-hidden="true"
                                >
                                    ›
                                </span>
                            </>
                        ) : (
                            <span
                                aria-current="page"
                                title={entry.path}
                            >
                                {entry.name}
                            </span>
                        )}
                    </li>
                ))}
            </ol>
        </nav>
    );
}
