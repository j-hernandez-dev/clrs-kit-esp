// Las pruebas escritas en CLRS con `clrs.lib.tst`.
export {
    collectTestCoverage,
    discoverTests,
    findCoveredFiles,
    getTestTagCompletions,
    getTestTagHover,
    getTestTagTokens,
    mergeTestCoverage,
    readTestProgram,
    readTestSteps,
    TestDiagnosticsService,
    TestExecutor,
    TestSessionProcess
} from "../../testing/index.js";
export { CoverageKind } from "../../runtime/CoveragePoint.js";
