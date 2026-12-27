import {
    GuiRuntimePreparation,
    NodeGtkDependencyManager,
    RunTestsUseCase
} from "../../src/api/host/execution.js";
import { formatDeveloperError } from "../../src/api/shared/diagnostics.js";
import { TestExecutor, TestSessionProcess } from "../../src/api/host/testing.js";
import { TestCoverageReporter } from "../testing/TestCoverageReporter.js";
import { TestCoverageStore } from "../testing/TestCoverageStore.js";
import { TestResultStore } from "../testing/TestResultStore.js";
import { TestRunController } from "../testing/TestRunController.js";
import { TestTree } from "../testing/TestTree.js";
import { TestWorkspace } from "../testing/TestWorkspace.js";
import { registerTestTags } from "../commands/TestTags.js";
import { CLRSTestTagProvider } from "../providers/TestTagProvider.js";
import {
    guardWorkspacePort,
    WorkspaceCapability
} from "../security/WorkspaceCapabilities.js";

export function createTestingCapability(host, { compilationService, testDebugger, executionTraceService }, options) {
    const { vscode, context, config, capabilities, developerLogger } = host;
    const lifecycle = host.createScope();
    const runtimePreparation = options.testRuntimePreparation ?? compilationService.runtimePreparation ??
        new GuiRuntimePreparation({ dependencyManager: new NodeGtkDependencyManager({ extensionRoot: context.extensionPath }) });
    const testRuntimePreparation = guardWorkspacePort(
        capabilities, WorkspaceCapability.PREPARE_GUI, runtimePreparation, ["prepare"]);

    const testTagProvider = new CLRSTestTagProvider({
        vscodeApi: vscode, languageId: config.languageId, developerLogger
    });
    registerTestTags({ vscodeApi: vscode, provider: testTagProvider, lifecycle, languageId: config.languageId });

    const workspace = new TestWorkspace(vscode);
    const tree = new TestTree({
        vscodeApi: vscode, workspace, debounceMs: config.diagnosticsDebounceMs, developerLogger
    });
    const coverageStore = new TestCoverageStore();
    const resultStore = new TestResultStore();
    const runController = new TestRunController({
        coverageReporter: new TestCoverageReporter({ vscodeApi: vscode, coverageStore }),
        resultStore,
        vscodeApi: vscode, tree, workspace, testDebugger, capabilities, developerLogger,
        runTestsUseCase: options.runTestsUseCase ?? new RunTestsUseCase({
            compilationService,
            testExecutor: new TestExecutor({
                generator: compilationService.generator,
                runtimePreparation: testRuntimePreparation,
                sessionProcess: guardWorkspacePort(
                    capabilities, WorkspaceCapability.RUN_TESTS,
                    options.testSessionProcess ?? new TestSessionProcess(), ["run"])
            })
        })
    });

    lifecycle.add(coverageStore, resultStore, resultStore.follow(executionTraceService), tree, runController);
    runController.start();

    // Un fallo al buscar las pruebas no impide usar las demás herramientas.
    const ready = tree.start().catch(error => developerLogger.error?.(formatDeveloperError(error)));

    return {
        coverageStore,
        resultStore,
        debugFile: (filePath, options) => runController.debugFile(filePath, options),
        publicView() {
            return Object.freeze({ tree, runController, coverageStore, resultStore, ready });
        }
    };
}
