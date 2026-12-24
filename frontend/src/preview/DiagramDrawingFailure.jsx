import { ErrorState } from "../controls/ViewState.jsx";

const MESSAGES = Object.freeze([{
    message: "El código es válido: falló el dibujo. Inténtalo de nuevo o elige una sola función en «Flujo visible»."
}]);

/** El programa es válido, pero su dibujo falló. Ocupa el lienzo y deja las barras a la vista. */
export default function DiagramDrawingFailure({ onRetry }) {
    return (
        <ErrorState view="diagram" title="No se pudo dibujar el diagrama" messages={MESSAGES}>
            <button type="button" className="ui-button ui-button-secondary" onClick={onRetry}>
                Reintentar
            </button>
        </ErrorState>
    );
}
