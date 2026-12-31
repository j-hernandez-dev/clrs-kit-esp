import { GUI_FUNCTIONS } from "./gui/GuiCostCatalog.js";
import { MEMORY_FUNCTIONS } from "./memory/MemoryCatalog.js";
import { CLRS_STANDARD_LIBRARY } from "./StandardLibraryCatalog.js";
import { TESTING_FUNCTIONS } from "./testing/TestingFunctionCatalog.js";

const CONTRACTS = new Map([CLRS_STANDARD_LIBRARY, GUI_FUNCTIONS, TESTING_FUNCTIONS, MEMORY_FUNCTIONS].flatMap(Object.entries));

/** Qué devuelve y cuánto trabaja una función de una biblioteca, o null si el nombre no es de ninguna. */
export function getStandardLibraryContract(name) {
    return CONTRACTS.get(name) ?? null;
}
