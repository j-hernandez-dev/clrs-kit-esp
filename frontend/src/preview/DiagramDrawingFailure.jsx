/** El programa es válido, pero su dibujo falló: no dejar un lienzo vacío sin explicación. */
export default function DiagramDrawingFailure({ onRetry }) {
    return (
        <div className="diagram-drawing-failure" role="alert">
            <strong>No se pudo dibujar el diagrama</strong>
            <p>El código es válido: falló el dibujo. Inténtalo de nuevo o elige una sola función en «Flujo visible».</p>
            <button type="button" className="ui-button ui-button-secondary" onClick={onRetry}>
                Reintentar
            </button>
        </div>
    );
}
