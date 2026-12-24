import {
    useEffect,
    useRef
} from "react";
import {
    describeInclude,
    describeIncludeStatus,
    hasIncludeProblems
} from "./DiagramIncludesModel.js";
import { useExitPresence } from "../hooks/useExitPresence.js";
import Icon from "../icons/Icon.jsx";

const TITLE = "Inclusiones";
const HIDE_LABEL = "Ocultar las inclusiones";
const ADD_LABEL = "Incluir una biblioteca o un archivo";

/**
 * Inclusiones directas del archivo: agregarlas, quitarlas y abrir las que son
 * archivos. Se muestra aunque el código tenga errores, que es cuando más se
 * necesita.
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
    // Al ocultarlo, la pastilla espera a que termine de salir.
    const { mounted, closing } = useExitPresence(open);
    const toggle = next => {
        restoreFocusRef.current = true;
        onOpenChange(next);
    };

    // El botón usado desaparece: el foco pasa al que deshace la acción.
    useEffect(() => {
        if (restoreFocusRef.current && open === mounted) {
            restoreFocusRef.current = false;
            toggleRef.current?.focus();
        }
    }, [open, mounted]);

    if (!mounted) {
        const problems = hasIncludeProblems(includes);

        return (
            <button
                ref={toggleRef}
                type="button"
                className="diagram-includes-pill"
                aria-expanded="false"
                title={problems
                    ? "Mostrar las inclusiones. Alguna tiene problemas."
                    : "Mostrar las inclusiones"}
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
            className={
                "diagram-includes-panel" +
                (closing
                    ? " diagram-includes-panel-closing"
                    : "")
            }
            aria-label={TITLE}
        >
            <header className="diagram-includes-header">
                <h2>{TITLE}</h2>
                <button
                    type="button"
                    className="diagram-includes-icon-button"
                    title={ADD_LABEL}
                    aria-label={ADD_LABEL}
                    onClick={onAdd}
                >
                    <Icon name="add" />
                </button>
            </header>

            {includes.length === 0 ? (
                <p className="diagram-includes-empty">
                    Este archivo no incluye bibliotecas ni otros archivos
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
                    className="diagram-includes-icon-button"
                    title={HIDE_LABEL}
                    aria-label={HIDE_LABEL}
                    aria-expanded="true"
                    onClick={() => toggle(false)}
                >
                    <Icon name="chevrons-left" />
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
    const { detail, title } = describeInclude(include);
    const content = (
        <>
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
                {detail}
            </span>
        </>
    );

    return (
        <li className="diagram-include">
            {/* Una biblioteca no tiene un archivo que abrir. */}
            {include.library ? (
                <div
                    className="diagram-include-summary"
                    title={title}
                >
                    {content}
                </div>
            ) : (
                <button
                    type="button"
                    className="diagram-include-summary diagram-include-open"
                    title={title}
                    onClick={() => onSelect(include)}
                >
                    {content}
                </button>
            )}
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
                <Icon name="trash" />
            </button>
        </li>
    );
}
