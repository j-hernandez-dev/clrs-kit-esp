import { useEffect, useId, useRef } from "react";
import Select from "../controls/Select.jsx";
import { addMethod, chooseMethod, removeMethod } from "../editor/DiagramMethodLinksModel.js";
import Icon from "../icons/Icon.jsx";

/** Por qué no se puede aceptar todavía. */
export const INVALID_METHODS = "Revisa los métodos: alguno no se puede enlazar";
const ADD = "Agregar método";

/**
 * Los métodos de una estructura: una lista por función enlazada, con su papelera, y debajo el
 * botón que agrega otra. Empieza sin ninguna. Nada cambia en el código hasta aceptar.
 *
 * @param {{
 *   label: string, value: string, links: object, disabled: boolean, readOnly?: boolean, onChange: (value: string) => void
 * }} props `links`: ver `describeStructureMethods`
 */
export default function DiagramMethodLinks({ label, value, links, disabled, readOnly = false, onChange }) {
    const { names, rows, released, options } = links;
    const labelId = useId();
    const groupRef = useRef(null);
    const addRef = useRef(null);
    // El control que recibe el foco cuando cambia el número de listas.
    const nextFocusRef = useRef(null);
    const isLocked = disabled || readOnly;

    useEffect(() => {
        const next = nextFocusRef.current;

        nextFocusRef.current = null;
        if (next === null) { return; }

        const control = groupRef.current.querySelectorAll("select")[next] ?? addRef.current;

        control?.focus({ preventScroll: true });
        // El botón de agregar queda a la vista: se puede seguir pulsando.
        addRef.current?.scrollIntoView({ block: "nearest" });
    }, [names.length]);

    const change = (next, focus) => {
        nextFocusRef.current = focus;
        onChange(next);
    };

    return (
        <div ref={groupRef} className="diagram-node-editor-field diagram-method-links" role="group" aria-labelledby={labelId}>
            <span id={labelId}>{label}</span>

            {names.map((name, index) => {
                const title = name === "" ? "Quitar método" : `Quitar ${name}`;

                return (
                    <div key={index} className="diagram-method-link">
                        <div className="diagram-method-link-row">
                            <Select
                                value={name}
                                options={options[index]}
                                aria-label={`Método ${index + 1}`}
                                disabled={isLocked}
                                onChange={chosen => change(chooseMethod(value, index, chosen), null)}
                            />
                            {!readOnly && (
                                <button
                                    type="button"
                                    className="diagram-form-icon-button"
                                    title={title}
                                    aria-label={title}
                                    disabled={disabled}
                                    onClick={() => change(removeMethod(value, index), Math.min(index, names.length - 2))}
                                >
                                    <Icon name="trash" />
                                </button>
                            )}
                        </div>
                        {rows[index] && <MethodLinkNotes row={rows[index]} />}
                    </div>
                );
            })}

            {!readOnly && (
                <button
                    ref={addRef}
                    type="button"
                    className="diagram-form-icon-button diagram-method-link-add"
                    title={ADD}
                    aria-label={ADD}
                    disabled={disabled}
                    onClick={() => change(addMethod(value), names.length)}
                >
                    <Icon name="add" />
                </button>
            )}

            {released.map(row => (
                <div key={row.name} className="diagram-method-link">
                    <MethodLinkNotes row={row} prefix="Volverá a ser una función: " />
                </div>
            ))}
        </div>
    );
}

/** Cómo queda la firma, qué pasa con sus llamadas y, si no se puede, por qué. */
function MethodLinkNotes({ row: { signature, notes, problem }, prefix = "" }) {
    return (
        <div className="diagram-method-link-notes" role="status">
            {signature && <p>{prefix}<code>{signature}</code></p>}
            {problem === null && notes.map(note => <p key={note}>{note}</p>)}
            {problem !== null && <p className="diagram-node-editor-field-error">{problem}</p>}
        </div>
    );
}
