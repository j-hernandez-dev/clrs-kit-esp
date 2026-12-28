import {
    GRAPHIC_CONTRAST, TEXT_CONTRAST, ensureContrast, flattenColor, getColorAppearance, normalizeColor
} from "../Color.js";
import { defineDiagramTheme, forNodes } from "../DiagramTheme.js";

const DARK_FALLBACK_COLORS = Object.freeze({
    editorForeground: "#D4D4D4", widgetBackground: "#252526", inputBackground: "#313131",
    sideBarBackground: "#181818", hoverBackground: "#252526", border: "#454545", focusBorder: "#007ACC",
    buttonBackground: "#0E639C", buttonForeground: "#FFFFFF", inputForeground: "#CCCCCC"
});

const LIGHT_FALLBACK_COLORS = Object.freeze({
    editorForeground: "#202020", widgetBackground: "#F3F3F3", inputBackground: "#FFFFFF",
    sideBarBackground: "#F8F8F8", hoverBackground: "#F3F3F3", border: "#B8B8B8", focusBorder: "#0066B8",
    buttonBackground: "#007ACC", buttonForeground: "#FFFFFF", inputForeground: "#202020"
});

/**
 * Tema adaptativo con los colores efectivos del editor. Nunca conserva
 * referencias `var(--vscode-...)`: el mismo objeto sirve para exportar.
 *
 * Un tema de VS Code no garantiza que un color pensado para la barra lateral o
 * un campo se distinga en el diagrama. Los que no llegan al contraste mínimo se
 * ajustan sin cambiar de tono; los demás se usan tal cual.
 */
export function createVSCodeTheme(resolveColor = (name, fallback) => fallback) {
    // Primera variable con un color válido; las que faltan siguen la cadena.
    function read(names, fallback) {
        for (const name of [names].flat()) {
            let value;
            try { value = normalizeColor(resolveColor("--vscode-" + name, null)); }
            catch { value = null; }
            if (value) { return value; }
        }
        return fallback;
    }

    const canvas = flattenColor(read("editor-background", "#1E1E1E"), "#000000");
    const base = getColorAppearance(canvas) === "dark" ? DARK_FALLBACK_COLORS : LIGHT_FALLBACK_COLORS;
    const foreground = read("editor-foreground", base.editorForeground);
    const border = read(["contrastBorder", "editorWidget-border", "panel-border"], base.border);
    const focus = read(["contrastActiveBorder", "focusBorder"], base.focusBorder);

    function figure(fill, stroke, text) {
        return {
            fill,
            stroke: ensureContrast(stroke, canvas, GRAPHIC_CONTRAST),
            text: ensureContrast(text, flattenColor(fill, canvas), TEXT_CONTRAST)
        };
    }

    return defineDiagramTheme({
        id: "vscode", name: "VS Code",
        canvas: { background: canvas },
        arrow: { color: ensureContrast(foreground, canvas, GRAPHIC_CONTRAST) },
        subgraph: { fill: canvas, stroke: border, text: ensureContrast(foreground, canvas, TEXT_CONTRAST) },
        nodes: {
            ...forNodes(["merge", "process"], figure(read("editorWidget-background", base.widgetBackground),
                read("symbolIcon-variableForeground", border), foreground)),
            call: figure(read("sideBar-background", base.sideBarBackground),
                read("symbolIcon-functionForeground", focus), foreground),
            ...forNodes(["start", "return"], figure(read("button-background", base.buttonBackground), focus,
                read("button-foreground", base.buttonForeground))),
            ...forNodes(["decision", "preparation"], figure(read("input-background", base.inputBackground),
                read("editorWarning-foreground", focus), read("input-foreground", base.inputForeground))),
            ...forNodes(["read", "write"], figure(read("editorHoverWidget-background", base.hoverBackground),
                read("textLink-foreground", focus), foreground)),
            structure: figure(read("editorWidget-background", base.widgetBackground),
                read(["symbolIcon-classForeground", "symbolIcon-structForeground"], focus), foreground)
        }
    });
}

/** Captura los valores efectivos de las variables de VS Code. */
export function createDocumentColorResolver(ownerDocument) {
    const root = ownerDocument?.documentElement;
    const view = ownerDocument?.defaultView;
    const computedStyle = root && view ? view.getComputedStyle(root) : null;
    return (variableName, fallback) => computedStyle?.getPropertyValue(variableName).trim() || fallback;
}
