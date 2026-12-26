import { GuiFunctionName } from "../../standard-library/LibraryNames.js";
/** Tema de la sesión. No cambia nada si el programa no lo pide, y al terminar repone lo que había. */
export function createGuiTheme({ Gtk, fail }) {
    const settings = () => Gtk.Settings.getDefault() ?? fail("CLRS_GUI_NATIVE_OPERATION_FAILED");
    let initial = null;
    let mode = "sistema";
    const remember = () => { initial ??= { name: settings().gtkThemeName, dark: settings().gtkApplicationPreferDarkTheme }; };
    const operations = {
        [GuiFunctionName.GET_THEME]: () => settings().gtkThemeName,
        [GuiFunctionName.GET_THEME_MODE]: () => mode,
        [GuiFunctionName.SET_THEME](name) { remember(); settings().gtkThemeName = name; },
        [GuiFunctionName.SET_THEME_MODE](wanted) {
            remember();
            settings().gtkApplicationPreferDarkTheme = wanted === "sistema" ? initial.dark : wanted === "oscuro";
            mode = wanted;
        }
    };
    return {
        invoke(name, args) { return operations[name](...args); },
        dispose() {
            if (!initial) { return; }
            const { name, dark } = initial;
            initial = null; mode = "sistema";
            try { settings().gtkThemeName = name; }
            finally { settings().gtkApplicationPreferDarkTheme = dark; }
        }
    };
}
