import { ApplicationError, applicationFailure, applicationSuccess } from "../../src/api/shared/application.js";

/**
 * Lo que hace falta antes de dar un programa a CLRS SDK: permiso, un SDK que sirva y el archivo guardado.
 *
 * @param {any} document el que está en uso, o null
 * @param {{
 *   capability: string, capabilities: any, sdk: any, present: (error: any) => any, isCurrent?: () => boolean
 * }} options `present` enseña el error y da el resultado
 * @returns {Promise<{ sdk: any, result?: undefined } | { sdk?: undefined, result: any }>} `result` si no se puede seguir
 */
export async function prepareProgram(document, { capability, capabilities, sdk: installed, present, isCurrent = () => true }) {
    const denied = capabilities.check(capability);

    if (denied) { return { result: present(denied) }; }
    if (!document) { return { result: present(ApplicationError.noActiveDocument()) }; }

    // Antes de guardar: no se pide un nombre para un programa con el que no se va a poder hacer nada.
    let sdk;

    try {
        sdk = await installed.find();
    } catch (error) {
        installed.explain(error);
        return { result: applicationFailure(error) };
    }

    const saved = await document.save();

    if (saved === false || !isCurrent()) { return { result: applicationSuccess({ cancelled: true }) }; }

    // Guardar puede tardar lo que tarde la persona.
    const deniedNow = capabilities.check(capability);

    return deniedNow ? { result: present(deniedNow) } : { sdk };
}
