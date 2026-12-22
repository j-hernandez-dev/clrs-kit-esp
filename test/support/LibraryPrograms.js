import { tokenizeSource } from "../../src/language/LanguageFrontend.js";
import { LIBRARY_MODULE_NAMES, libraryModuleOf } from "../../src/standard-library/LibraryNames.js";

/**
 * El programa con la línea `incluir` de cada biblioteca que usa. Es para los
 * bancos de programas que prueban otra cosa, como los de complejidad: así sus
 * fuentes solo contienen el algoritmo. Un programa que ya tiene cabecera no
 * cambia, y las pruebas de la inclusión escriben sus líneas.
 *
 * @param {string} source
 */
export function withLibraries(source) {
    const names = tokenizeSource(source).map(token => token.image);

    if (names[0] === "incluir") {
        return source;
    }

    const used = new Set(names.map(libraryModuleOf));

    return LIBRARY_MODULE_NAMES
        .filter(library => used.has(library))
        .map(library => `incluir "${library}"\n`)
        .join("") + source;
}
