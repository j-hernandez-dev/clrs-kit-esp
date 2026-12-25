import { CLRS_STANDARD_LIBRARY } from "./StandardLibraryCatalog.js";
import { GUI_FUNCTION_DEFINITIONS } from "./gui/GuiFunctionCatalog.js";
import { TESTING_FUNCTION_DEFINITIONS } from "./testing/TestingFunctionCatalog.js";
import { getGuiOwnEntry } from "./gui/GuiContract.js";

/**
 * Catálogo declarativo de contratos de todas las bibliotecas. La presencia de un
 * contrato no indica que las dependencias necesarias para ejecutarlo estén instaladas.
 */
export const CLRS_STANDARD_LIBRARY_CONTRACTS = Object.freeze({
    ...CLRS_STANDARD_LIBRARY,
    ...GUI_FUNCTION_DEFINITIONS,
    ...TESTING_FUNCTION_DEFINITIONS
});

export const CLRS_STANDARD_LIBRARY_CONTRACT_NAMES = Object.freeze(
    Object.keys(CLRS_STANDARD_LIBRARY_CONTRACTS)
);

export function getStandardLibraryContract(name) {
    return getGuiOwnEntry(CLRS_STANDARD_LIBRARY_CONTRACTS, name);
}

export function getStandardLibraryCapability(name) {
    return getStandardLibraryContract(name)?.capability ?? null;
}
