/**
 * Direcciones de lectura del diagrama, compartidas por el modelo y la escena.
 */
export const DIRECTIONS = Object.freeze({

    /**
     * Flujo vertical
     * (Top -> Bottom)
     */
    VERTICAL: "TB",

    /**
     * Flujo horizontal
     * (Left -> Right)
     */
    HORIZONTAL: "LR"

});


/**
 * Dirección utilizada por defecto
 * al generar un diagrama.
 */
export const DEFAULT_DIRECTION =
    DIRECTIONS.VERTICAL;
