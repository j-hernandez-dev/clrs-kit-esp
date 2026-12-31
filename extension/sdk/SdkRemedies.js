import { EXTENSION_ID, SDK_FOLDER_SETTING } from "../config/ExtensionConfiguration.js";
import { PREVIOUS_VERSION, SdkProblem } from "./SdkLocator.js";

/** Cada arreglo es una orden de VS Code, así que vale igual en un aviso, en la barra de estado y en una lista. */
const DOWNLOAD = { title: "Descargar CLRS SDK", command: "CLRS.downloadSdk" };
const CHOOSE_FOLDER = { title: "Indicar su carpeta", command: "CLRS.chooseSdkFolder" };
const CHOOSE_ANOTHER = { ...CHOOSE_FOLDER, title: "Indicar otra carpeta" };
const OPEN_SETTING = { title: "Abrir el ajuste", command: "workbench.action.openSettings", arguments: [SDK_FOLDER_SETTING] };
const UPDATE_EXTENSION = { title: "Actualizar CLRS Kit", command: "extension.open", arguments: [EXTENSION_ID] };
const RETURN_TO_PREVIOUS = { title: `Volver a la ${PREVIOUS_VERSION}`, command: "CLRS.installPreviousVersion" };

const REMEDIES = Object.freeze({
    [SdkProblem.NOT_FOUND]: ["Falta instalar CLRS SDK", DOWNLOAD, CHOOSE_FOLDER],
    [SdkProblem.WRONG_FOLDER]: ["CLRS SDK no está en la carpeta indicada", CHOOSE_ANOTHER, OPEN_SETTING, DOWNLOAD],
    [SdkProblem.OLD]: ["Hay que actualizar CLRS SDK", DOWNLOAD, CHOOSE_ANOTHER],
    [SdkProblem.NEW]: ["Hay que actualizar CLRS Kit", UPDATE_EXTENSION, CHOOSE_ANOTHER],
    [SdkProblem.BROKEN]: ["CLRS SDK no se puede abrir", DOWNLOAD, CHOOSE_ANOTHER],
    [SdkProblem.UNSUPPORTED]: ["CLRS SDK no existe para este equipo", RETURN_TO_PREVIOUS]
});

/**
 * Qué se puede hacer cuando no hay un SDK que sirva.
 *
 * @param {{ code: string }} error uno de los de `SdkProblem`
 * @returns {{ summary: string, remedies: { title: string, command: string, arguments?: any[] }[] }} el primero es el más probable
 */
export function describeSdkProblem({ code }) {
    const [summary, ...remedies] = REMEDIES[code];

    return { summary, remedies };
}
