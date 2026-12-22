/** Lo que el usuario muestra u oculta en el editor durante esta sesión. */
export function createViewState(
    showCost = false,
    showInlayHints = true
) {
    return {
        showCost,
        showInlayHints
    };
}

export const ViewState =
    createViewState();
