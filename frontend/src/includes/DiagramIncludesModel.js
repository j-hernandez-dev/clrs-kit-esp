import {
    LIBRARY_MODULE_HELP,
    LIBRARY_MODULE_LABEL
} from "../../../src/api/shared/standard-library.js";

/**
 * Estado y textos del panel «Inclusiones», sin React.
 *
 * El panel está abierto a la izquierda, plegado como una pastilla en su
 * esquina inferior, o no existe: un fragmento no tiene cabecera propia.
 */

/** Ancho del panel abierto y espacio que ocupa la pastilla, en píxeles. */
export const INCLUDES_PANEL_WIDTH = 280;
export const INCLUDES_PILL_WIDTH = 184;

/** Desde este ancho hacia abajo no caben los dos paneles laterales. */
export const NARROW_LAYOUT_QUERY = "(max-width: 760px)";

const SIDE_MARGIN = 18;
const SIDE_GAP = 12;

const INITIAL_PANEL_STATE = Object.freeze({
    open: false,
    /** La primera lista recibida decide cómo empieza; después, la persona. */
    decided: false
});

export function createIncludesPanelState() {
    return INITIAL_PANEL_STATE;
}

/**
 * Empieza abierto si hay archivos que recorrer o problemas que ver, y no tapa
 * el diagrama. Casi todo programa incluye alguna biblioteca: para mostrarlas
 * basta la pastilla.
 */
export function receiveIncludes(state, { editable, includes, narrow }) {
    if (state.decided || !editable) {
        return state;
    }

    const relevant = includes.some(include => !include.library) || hasIncludeProblems(includes);

    return Object.freeze({ open: relevant && !narrow, decided: true });
}

export function setIncludesPanelOpen(state, open) {
    return state.open === open && state.decided
        ? state
        : Object.freeze({ open, decided: true });
}

/** @returns {"none"|"open"|"collapsed"} */
export function getIncludesPanelMode({ editable }, state) {
    if (!editable) {
        return "none";
    }

    return state.open ? "open" : "collapsed";
}

/** Franja izquierda del lienzo que tapa el panel abierto. */
export function getCanvasLeftInset(mode, narrow) {
    return mode === "open" && !narrow
        ? SIDE_MARGIN + INCLUDES_PANEL_WIDTH + SIDE_GAP
        : 0;
}

/** Cuánto se mueven la leyenda y los diagnósticos, que comparten la esquina. */
export function getCornerOffset(mode, narrow) {
    if (mode === "none" || narrow) {
        return 0;
    }

    return SIDE_GAP + (mode === "open" ? INCLUDES_PANEL_WIDTH : INCLUDES_PILL_WIDTH);
}

/** Segunda línea de una inclusión y su ayuda. */
export function describeInclude({ path, library }) {
    if (!library) {
        return { detail: path, title: path };
    }

    return {
        detail: LIBRARY_MODULE_LABEL[path] ?? "Biblioteca desconocida",
        title: LIBRARY_MODULE_HELP[path] ?? path
    };
}

/** Una inclusión sin problemas no lleva indicador. */
export function describeIncludeStatus({ status, message }) {
    switch (status) {
        case "missing":
            return { kind: "error", label: "No existe", detail: message ?? "No se encontró el archivo." };
        case "error":
            return { kind: "error", label: "Con errores", detail: message ?? "El archivo tiene errores." };
        case "unchecked":
            return {
                kind: "muted",
                label: "Sin revisar",
                detail: "Se revisará cuando este archivo no tenga errores de sintaxis."
            };
        default:
            return null;
    }
}

export function hasIncludeProblems(includes) {
    return includes.some(include => describeIncludeStatus(include)?.kind === "error");
}
