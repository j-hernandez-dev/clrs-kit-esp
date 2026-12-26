import { useLayoutEffect, useRef } from "react";

/**
 * Mientras se aplica una edición sus campos se deshabilitan y el navegador
 * retira el foco. Si el resultado es un rechazo hay que devolverlo al campo que
 * se escribía: sin él ni Escape ni el tabulador llegan al formulario que sigue
 * abierto, y en un botón la siguiente tecla haría otra cosa.
 */
export function useDialogRejectionFocus(dialogRef, operation) {
    const error = operation?.error ?? null;
    const lastFieldRef = useRef(null);

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        const remember = ({ target }) => {
            if (target.matches("input, textarea")) { lastFieldRef.current = target; }
        };

        dialog?.addEventListener("focusin", remember);

        return () => dialog?.removeEventListener("focusin", remember);
    }, [dialogRef]);

    // En la misma confirmación que muestra el error: no dejar un instante en el
    // que una tecla se pierda.
    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        if (!error || !dialog || dialog.contains(dialog.ownerDocument.activeElement)) { return; }

        const last = lastFieldRef.current;
        const target = dialog.contains(last) && last.matches(":enabled") ? last
            : dialog.querySelector("input:enabled, textarea:enabled") ?? dialog.querySelector("button:enabled");

        target?.focus({ preventScroll: true });
    }, [dialogRef, error, operation]);
}
