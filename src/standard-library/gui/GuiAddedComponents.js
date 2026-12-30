import { GUI_DOMAINS as D, guiParameter as arg } from "./GuiContract.js";
import { GUI_COMPONENTS } from "./GuiComponentCatalog.js";
import { AddedGuiFunctionName as A } from "../LibraryNames.js";

// Una propiedad de tamaño fijo: un número, un color o una de unas pocas opciones.
const bounded = (access = "RW") => ({ access, domain: D.number });
const ofComponent = (type, ...names) => Object.fromEntries(names.map(name => [name, GUI_COMPONENTS[type].properties[name]]));

/**
 * Los componentes que añade CLRS SDK a los de la 3.0.0, y su diseño está en `docs/sdk/componentes-nuevos.md`. El compilador en
 * JavaScript no los tiene: de sus propiedades sólo se dice lo que hace falta para saber cuánto cuestan.
 */
export const ADDED_GUI_COMPONENTS = {
    [A.COLOR_PICKER]: {
        description: "Crea un selector de color, con valores como \"#1F6CC9\".", parameters: [], properties: { color: bounded() }
    },
    [A.MENU_BUTTON]: {
        description: "Crea un botón que abre una lista de acciones.",
        parameters: [arg("texto", D.string, "Texto del botón."), arg("opciones", D.menuOptions, "Textos no vacíos de las opciones, en orden.")],
        properties: { ...ofComponent("Button", "texto", "icono", "marco"), ...ofComponent("Menu", "opciones") }
    },
    [A.STATUS_BAR]: {
        description: "Crea una barra para la parte inferior de una ventana, con un mensaje y componentes que sólo informan.",
        parameters: [], properties: ofComponent("Label", "texto")
    },
    [A.METER]: {
        description: "Crea un medidor, que muestra una magnitud dentro de un rango.",
        parameters: [arg("minimo", D.number, "Límite inferior."), arg("maximo", D.number, "Límite superior.")],
        properties: {
            ...Object.fromEntries(["valor", "minimo", "maximo", "bajo", "alto", "optimo"].map(name => [name, bounded()])), nivel: bounded("R"),
            ...ofComponent("ProgressBar", "texto", "mostrar_texto", "orientacion")
        }
    }
};
