import { TextFont } from "./TextShaper.js";

/**
 * Aspecto común de los PDF de la extensión: medidas, colores y estilos de
 * texto. Siempre es claro, porque está pensado para imprimirse.
 */

/** A4, en puntos. */
export const PAGE = Object.freeze({ width: 595.28, height: 841.89 });
export const MARGIN = 48;
/** Zona del contenido, entre el encabezado y el pie. */
export const FRAME = Object.freeze({ left: MARGIN, top: 86, bottom: PAGE.height - 56 });
export const WIDTH = PAGE.width - 2 * MARGIN;

export const INK = [28, 32, 45];
export const MUTED = [98, 104, 120];
export const LINE = [222, 226, 236];
export const PANEL = [246, 247, 251];
// Los dos colores del icono de la extensión.
export const BLUE = [37, 84, 235];
export const VIOLET = [104, 40, 214];
export const WARNING = [176, 74, 10];
export const SUCCESS = [22, 110, 58];
export const FAILURE = [186, 26, 26];

export const style = (font, size, color = INK) => ({ font, size, color });
export const BODY = style(TextFont.REGULAR, 9.5);
export const BODY_BOLD = style(TextFont.BOLD, 9.5);
export const NOTE = style(TextFont.REGULAR, 8.5, MUTED);
