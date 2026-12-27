// Metadatos públicos de CLRS. Consultarlos no prepara ni carga ningún runtime.
export {
    CLRS_STANDARD_LIBRARY,
    CLRS_STANDARD_LIBRARY_NAMES,
    CLRS_STANDARD_LIBRARY_HELP,
    CLRS_STANDARD_LIBRARY_CONTRACTS,
    CLRS_STANDARD_LIBRARY_CONTRACT_NAMES,
    CLRS_STANDARD_LIBRARY_CONTRACT_HELP,
    GUI_COMPONENTS,
    GUI_CONTRACT,
    GUI_DOMAINS,
    GUI_ENUMS,
    StandardLibraryCost,
    StandardLibraryReturnType,
    StandardLibrarySymbolicEffect,
    getGuiComponentDefinition,
    getStandardLibraryCapability,
    getStandardLibraryContract,
    getStandardLibraryContractHelp,
    getStandardLibraryDefinition,
    getStandardLibraryHelp
} from "../../standard-library/index.js";
export { PURE_STANDARD_FUNCTIONS } from "../../standard-library/StandardLibraryInvocation.js";
export { GUI_FUNCTION_DEFINITIONS } from "../../standard-library/gui/GuiFunctionCatalog.js";
export { isTestFile, NO_TESTS_MESSAGE, TEST_FILE_SUFFIX } from "../../standard-library/testing/TestConventions.js";
export { LIBRARY_MODULE_HELP, LIBRARY_MODULE_LABEL } from "../../standard-library/StandardLibraryHelpCatalog.js";
export {
    ENTRY_FUNCTION_NAME,
    GuiFunctionName,
    LIBRARY_MODULE_NAMES,
    StandardFunctionName,
    libraryModuleOf
} from "../../standard-library/LibraryNames.js";
