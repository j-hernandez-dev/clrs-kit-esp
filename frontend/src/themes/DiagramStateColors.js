import { GRAPHIC_CONTRAST, ensureContrast, normalizeColor } from "./Color.js";

// Los estados siguen el editor, como la barra y la leyenda. El lienzo puede
// tener otro fondo: un verde pensado para un editor oscuro se pierde en blanco.
const STATES = Object.freeze({
    success: ["--vscode-testing-iconPassed", "#73C991"],
    partial: ["--vscode-testing-iconQueued", "#CCA700"],
    unset: ["--vscode-testing-iconUnset", "#848484"],
    unknown: ["--vscode-descriptionForeground", "#9D9D9D"],
    error: ["--vscode-testing-iconFailed", "#F14C4C"],
    attention: ["--vscode-editorWarning-foreground", "#CCA700"],
    location: ["--vscode-editorInfo-foreground", "#60A5FA", "--vscode-focusBorder"],
    focus: ["--vscode-focusBorder", "#0078D4"]
});

// Por dónde pasó el programa es lo que más se mira: un verde intenso propio, no el
// del editor, que sobre un lienzo claro queda apagado. Se elige el que destaque.
const EXECUTION = Object.freeze(["#00E676", "#008A3E"]);
const EXECUTION_CONTRAST = 4;

/** Variables CSS para el lienzo. No forman parte del dibujo ni de su exportación.
 * Devuelve `previous` si ningún color cambió. */
export function createDiagramStateColors(theme, { resolveColor = (name, fallback) => fallback, previous = null } = {}) {
    const surfaces = [theme.subgraph.fill, theme.canvas.background];
    const colors = Object.freeze({
        // Símbolo de las insignias, sobre el color de su estado.
        "--diagram-surface": theme.subgraph.fill,
        "--diagram-state-execution": ensureContrast(EXECUTION[Number(theme.appearance === "light")], surfaces, EXECUTION_CONTRAST),
        ...Object.fromEntries(Object.entries(STATES).map(([state, [variable, fallback, alternative]]) => {
            const color = normalizeColor(resolveColor(variable, null)) ??
                normalizeColor(alternative && resolveColor(alternative, null)) ?? fallback;
            return ["--diagram-state-" + state, ensureContrast(color, surfaces, GRAPHIC_CONTRAST)];
        }))
    });
    return Object.keys(colors).every(name => colors[name] === previous?.[name]) ? previous : colors;
}
