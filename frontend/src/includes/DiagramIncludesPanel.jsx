import {
    useEffect,
    useRef
} from "react";
import {
    describeIncludeStatus,
    hasIncludeProblems
} from "./DiagramIncludesModel.js";

const TITLE = "Archivos incluidos";

/**
 * Inclusiones directas del archivo: abrirlas, agregarlas y quitarlas. Se
 * muestra aunque el código tenga errores, que es cuando más se necesita.
 */
export default function DiagramIncludesPanel({
    open,
    includes,
    onOpenChange,
    onAdd,
    onRemove,
    onSelect
}) {
    const toggleRef = useRef(null);
    const restoreFocusRef = useRef(false);
    const toggle = next => {
        restoreFocusRef.current = true;
        onOpenChange(next);
    };

    // El botón usado desaparece: el foco pasa al que deshace la acción.
    useEffect(() => {
        if (restoreFocusRef.current) {
            restoreFocusRef.current = false;
            toggleRef.current?.focus();
        }
    }, [open]);

    if (!open) {
        const problems = hasIncludeProblems(includes);

        return (
            <button
                ref={toggleRef}
                type="button"
                className="diagram-includes-pill"
                aria-expanded="false"
                title={problems
                    ? "Mostrar los archivos incluidos. Alguno tiene problemas."
                    : "Mostrar los archivos incluidos"}
                onClick={() => toggle(true)}
            >
                <span>{TITLE} ({includes.length})</span>
                {problems && (
                    <span
                        className="diagram-includes-pill-problem"
                        role="img"
                        aria-label="Con problemas"
                    >
                        !
                    </span>
                )}
            </button>
        );
    }

    return (
        <aside
            className="diagram-includes-panel"
            aria-label={TITLE}
        >
            <header className="diagram-includes-header">
                <h2>{TITLE}</h2>
                <button
                    type="button"
                    className="diagram-includes-icon-button"
                    title="Incluir un archivo"
                    aria-label="Incluir un archivo"
                    onClick={onAdd}
                >
                    +
                </button>
            </header>

            {includes.length === 0 ? (
                <p className="diagram-includes-empty">
                    Este archivo no incluye otros archivos
                </p>
            ) : (
                <ul className="diagram-includes-list">
                    {includes.map(include => (
                        <DiagramInclude
                            key={`${include.index}:${include.path}`}
                            include={include}
                            onRemove={onRemove}
                            onSelect={onSelect}
                        />
                    ))}
                </ul>
            )}

            <footer className="diagram-includes-footer">
                <button
                    ref={toggleRef}
                    type="button"
                    className="diagram-node-editor-action"
                    aria-expanded="true"
                    onClick={() => toggle(false)}
                >
                    Ocultar
                </button>
            </footer>
        </aside>
    );
}

function DiagramInclude({
    include,
    onRemove,
    onSelect
}) {
    const status = describeIncludeStatus(include);

    return (
        <li className="diagram-include">
            <button
                type="button"
                className="diagram-include-open"
                title={include.path}
                onClick={() => onSelect(include)}
            >
                <span className="diagram-include-name">
                    <strong>{include.name}</strong>
                    {status && (
                        <span
                            className={
                                "diagram-include-status " +
                                `diagram-include-status-${status.kind}`
                            }
                            title={status.detail}
                        >
                            {status.label}
                        </span>
                    )}
                </span>
                <span className="diagram-include-path">
                    {include.path}
                </span>
            </button>
            <button
                type="button"
                className={
                    "diagram-includes-icon-button " +
                    "diagram-include-remove"
                }
                title={`Quitar ${include.name}`}
                aria-label={`Quitar ${include.name}`}
                onClick={() => onRemove(include)}
            >
                <TrashIcon />
            </button>
        </li>
    );
}

function TrashIcon() {
    return (
        <svg
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M2.5 4.5h11M6 4.5V3a.7.7 0 0 1 .7-.7h2.6A.7.7 0 0 1 10 3v1.5M4 4.5l.6 8.4a.9.9 0 0 0 .9.8h5a.9.9 0 0 0 .9-.8l.6-8.4M6.7 7v4M9.3 7v4" />
        </svg>
    );
}
