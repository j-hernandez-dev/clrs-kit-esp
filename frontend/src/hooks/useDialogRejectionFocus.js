import { useLayoutEffect } from "react";

/**
 * Mientras se aplica una edición sus campos se deshabilitan y el navegador
 * retira el foco. Si el resultado es un rechazo hay que devolverlo: sin él ni
 * Escape ni el tabulador llegan al formulario que sigue abierto.
 */
export function useDialogRejectionFocus(dialogRef, operation) {
    const error = operation?.error ?? null;
    // En la misma confirmación que muestra el error: no dejar un instante en el
    // que una tecla se pierda.
    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        if (!error || !dialog || dialog.contains(dialog.ownerDocument.activeElement)) { return; }
        dialog.querySelector("input:enabled, textarea:enabled, button:enabled")?.focus({ preventScroll: true });
    }, [dialogRef, error, operation]);
}
