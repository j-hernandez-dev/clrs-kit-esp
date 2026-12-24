import { useCallback, useEffect, useRef, useState } from "react";

const NONE = Object.freeze(new Set());

/**
 * Qué campos de un formulario se pueden revisar: los que ya se dejaron. Al
 * volver a escribir en uno, su aviso se retira hasta que se deje otra vez.
 *
 * @param {{ current: HTMLElement|null }} dialogRef
 * @param {string} form cambia si el formulario pasa a tener otros campos
 */
export function useFieldReview(dialogRef, form) {
    const [review, setReview] = useState({ form, names: NONE });
    const pointer = useRef({ isDown: false, waiting: [] });
    const names = review.form === form ? review.names : NONE;

    // Un aviso cambia el alto del formulario: si aparece con el botón del ratón
    // pulsado, lo que se iba a pulsar se mueve y la pulsación se pierde.
    useEffect(() => {
        const dialog = dialogRef.current;
        const view = dialog.ownerDocument.defaultView;
        const press = () => { pointer.current.isDown = true; };
        const release = () => {
            pointer.current.isDown = false;
            view.setTimeout(() => pointer.current.waiting.splice(0).forEach(leave => leave()));
        };

        dialog.addEventListener("pointerdown", press, true);
        view.addEventListener("pointerup", release, true);
        view.addEventListener("pointercancel", release, true);

        return () => {
            dialog.removeEventListener("pointerdown", press, true);
            view.removeEventListener("pointerup", release, true);
            view.removeEventListener("pointercancel", release, true);
        };
    }, [dialogRef]);

    const change = useCallback((name, isReviewed) => setReview(current => {
        const previous = current.form === form ? current.names : NONE;

        if (previous.has(name) === isReviewed) {
            return current;
        }

        const next = new Set(previous);
        next[isReviewed ? "add" : "delete"](name);

        return { form, names: next };
    }), [form]);

    return {
        isReviewed: name => names.has(name),
        edit: name => change(name, false),
        leave(event) {
            const { target } = event;
            const { name } = target;

            // Al pasar a otra ventana el campo sigue siendo el activo: no se dejó.
            if (target.ownerDocument.activeElement === target) {
                return;
            }

            if (pointer.current.isDown) {
                pointer.current.waiting.push(() => change(name, true));
            } else {
                change(name, true);
            }
        }
    };
}
