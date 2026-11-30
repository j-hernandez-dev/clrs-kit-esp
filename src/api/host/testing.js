// Descubrimiento, ejecución y resultados de pruebas CLRS.
export { ExecutionCoverageKind } from "../../runtime/ExecutionCoverageEvent.js";
export {
    accumulateCLRSTestCoverage,
    CLRS_TEST_COMPARISON_LABELS,
    CLRS_TEST_DOCUMENT_SUFFIX,
    CLRS_TEST_LIMITS,
    CLRSNodeTestProcessRunner,
    CLRSTestDiscoveryService,
    CLRSTestExecutor,
    CLRSTestFailureKind,
    CLRSTestResultStatus,
    createCLRSTestCoverage,
    createCLRSTestResult,
    createCLRSTestResultFromDebug,
    createCLRSTestSuite,
    createCompletedCLRSTestResult,
    deriveCLRSTestCaseSeed
} from "../../testing/index.js";
