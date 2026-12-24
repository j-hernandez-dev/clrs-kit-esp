import { CLASSIC_THEME } from "./presets/ClassicTheme.js";
import { DARK_THEME } from "./presets/DarkTheme.js";
import { MODERN_THEME } from "./presets/ModernTheme.js";
import { PASTEL_THEME } from "./presets/PastelTheme.js";
import { SOBER_THEME } from "./presets/SoberTheme.js";
import { createVSCodeTheme } from "./presets/VSCodeTheme.js";

export const DEFAULT_THEME_ID = "vscode";

// Los identificadores son la preferencia elegida en el panel: no renombrarlos.
const PRESETS = new Map([CLASSIC_THEME, MODERN_THEME, PASTEL_THEME, SOBER_THEME, DARK_THEME]
    .map(theme => [theme.id, Object.freeze({ theme })]));

const AVAILABLE_THEMES = Object.freeze([
    { id: DEFAULT_THEME_ID, name: "◈ VS Code" },
    { id: "classic", name: "❦ Clásico" },
    { id: "modern", name: "✦ Moderno" },
    { id: "pastel", name: "✿ Pastel" },
    { id: "sober", name: "⬒ Sobrio" },
    { id: "dark", name: "◐ Oscuro" }
].map(Object.freeze));

/**
 * Configuración de un tema. Un identificador desconocido usa el adaptativo.
 * Con `previous` se devuelve esa misma referencia si los colores no cambiaron:
 * VS Code también modifica el documento por motivos ajenos al tema.
 */
export function getTheme(themeName = DEFAULT_THEME_ID, { resolveColor, previous = null } = {}) {
    const preset = PRESETS.get(themeName);
    if (preset) { return preset; }
    const theme = createVSCodeTheme(resolveColor);
    return JSON.stringify(theme) === JSON.stringify(previous?.theme) ? previous : Object.freeze({ theme });
}

export function getAvailableThemes() { return AVAILABLE_THEMES; }
