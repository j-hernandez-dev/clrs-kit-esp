import { NODE_GTK_RUNTIME_DEPENDENCY } from "../../standard-library/gui/GuiContract.js";
import { getGuiRuntimeFactorySource } from "../../runtime/gui/GuiRuntimeSource.js";

/** El proyecto distribuible no conoce rutas, Node ni bindings privados del editor. */
export function createGuiExportContext() {
    return Object.freeze({ gui: Object.freeze({
        moduleUrl: NODE_GTK_RUNTIME_DEPENDENCY.name,
        factorySource: getGuiRuntimeFactorySource()
    }) });
}
