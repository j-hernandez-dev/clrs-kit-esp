import { formatDeveloperError } from "../../src/api/shared/diagnostics.js";
import { runSdkTests } from "../testing/SdkTestRun.js";
import { TestCoverageReporter } from "../testing/TestCoverageReporter.js";
import { TestCoverageStore } from "../testing/TestCoverageStore.js";
import { TestDebugger } from "../testing/TestDebugger.js";
import { TestResultStore } from "../testing/TestResultStore.js";
import { TestRunController } from "../testing/TestRunController.js";
import { TestTree } from "../testing/TestTree.js";
import { TestWorkspace } from "../testing/TestWorkspace.js";

/** El panel de pruebas. Cuáles hay, y su ejecución, su cobertura y su depuración, lo da CLRS SDK. */
export function createTestingCapability(host, { sdk, languageServer, languageReady, executionTraceService }) {
    const { vscode, config, capabilities, developerLogger } = host;
    const lifecycle = host.createScope();
    const workspace = new TestWorkspace(vscode);
    const tree = new TestTree({
        vscodeApi: vscode, workspace, debounceMs: config.diagnosticsDebounceMs, developerLogger,
        listTests: async text => languageServer.isConnected ? languageServer.request("clrs/tests", { text }) : null
    });
    const coverageStore = new TestCoverageStore();
    const resultStore = new TestResultStore();
    const runController = new TestRunController({
        vscodeApi: vscode, tree, workspace, sdk, capabilities, developerLogger, resultStore,
        runTests: runSdkTests,
        testDebugger: new TestDebugger({ vscodeApi: vscode, debugType: config.debugType }),
        coverageReporter: new TestCoverageReporter({ vscodeApi: vscode, coverageStore })
    });

    lifecycle.add(coverageStore, resultStore, resultStore.follow(executionTraceService), tree, runController);
    runController.start();

    const start = async () => {
        await languageReady;
        await tree.start();
        // Si el SDK se instala después, entonces se sabe qué pruebas hay.
        lifecycle.add(languageServer.onDidConnect(() => { void tree.refresh(); }));
    };
    // Un fallo al buscar las pruebas no impide usar las demás herramientas.
    const ready = start().catch(error => developerLogger.error?.(formatDeveloperError(error)));

    return {
        coverageStore,
        resultStore,
        debugFile: (filePath, options) => runController.debugFile(filePath, options),
        publicView() {
            return Object.freeze({ tree, runController, coverageStore, resultStore, ready });
        }
    };
}
