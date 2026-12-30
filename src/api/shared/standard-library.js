// Metadatos públicos de CLRS. Consultarlos no prepara ni carga ningún runtime.
export {
    CLRS_STANDARD_LIBRARY_CONTRACT_NAMES,
    getStandardLibraryHelp
} from "../../standard-library/index.js";
export { acceptsArguments, describeCallable, explainArguments } from "../../standard-library/CallArguments.js";
export { PURE_MEMORY_FUNCTIONS, PURE_STANDARD_FUNCTIONS } from "../../standard-library/StandardLibraryInvocation.js";
export { describeTestName, isTestFile, isTestFunction, NO_TESTS_MESSAGE, TEST_FILE_SUFFIX } from "../../standard-library/testing/TestConventions.js";
export { LIBRARY_MODULE_HELP, LIBRARY_MODULE_LABEL } from "../../standard-library/StandardLibraryHelpCatalog.js";
export {
    ENTRY_FUNCTION_NAME,
    LIBRARY_MODULE_NAMES,
    LibraryModule,
    libraryModuleOf
} from "../../standard-library/LibraryNames.js";
