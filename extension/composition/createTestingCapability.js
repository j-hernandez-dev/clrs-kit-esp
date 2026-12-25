import {
    GuiRuntimePreparation,
    NodeGtkDependencyManager
} from "../../src/api/host/execution.js";
import { requirePort } from "../../src/api/shared/application.js";
import {
    CLRSNodeTestProcessRunner,
    CLRSTestDiscoveryService,
    CLRSTestExecutor
} from "../../src/api/host/testing.js";
import {
    CLRSTestDebugController,
    CLRSTestCoveragePresenter,
    CLRSTestCoverageStore,
    CLRSTestDiscoveryController,
    CLRSTestResultPresenter,
    CLRSTestRunController,
    VSCodeCLRSTestWorkspace
} from "../testing/index.js";
import { registerTestTags } from "../commands/TestTags.js";
import { CLRSTestTagProvider } from "../providers/TestTagProvider.js";
import {
    guardWorkspacePort,
    WorkspaceCapability
} from "../security/WorkspaceCapabilities.js";

export function createTestingCapability(host, { compilationService, documentAnalysisService, debugExecutionTraceService }, options) {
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

    const clrsTestWorkspace =
        options.clrsTestWorkspace ??
        new VSCodeCLRSTestWorkspace(vscode);
    const clrsTestDiscovery =
        options.clrsTestDiscovery ??
        new CLRSTestDiscoveryService({
            workspace: clrsTestWorkspace
        });

    requirePort(
        clrsTestDiscovery,
        "clrsTestDiscovery",
        [
            "discover",
            "refresh",
            "remove",
            "getSnapshot",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(clrsTestDiscovery);

    const clrsTestController =
        options.clrsTestController ??
        new CLRSTestDiscoveryController({
            vscodeApi: vscode,
            discovery: clrsTestDiscovery,
            workspace: clrsTestWorkspace,
            developerLogger
        });

    requirePort(
        clrsTestController,
        "clrsTestController",
        [
            "start",
            "refresh",
            "render",
            "attachExternalSource",
            "onDidActivate",
            "getMetadata",
            "getSnapshot",
            "dispose"
        ]
    );
    lifecycle.add(clrsTestController);

    const clrsTestDeclarativeReady =
        clrsTestController.start();

    void clrsTestDeclarativeReady.catch(error => {
        try {
            developerLogger.error?.(
                "CLRS test discovery initialization failed.",
                error
            );
        } catch {
            // El descubrimiento no bloquea las demás herramientas.
        }
    });

    const clrsTestProcessRunner = guardWorkspacePort(
        capabilities, WorkspaceCapability.RUN_TESTS,
        options.clrsTestProcessRunner ?? new CLRSNodeTestProcessRunner(), ["run"]);
    const clrsTestExecutor =
        options.clrsTestExecutor ??
        new CLRSTestExecutor({
            runtimePreparation: testRuntimePreparation,
            documentAnalysisService,
            javaScriptGenerator:
                compilationService.generator,
            processRunner:
                clrsTestProcessRunner,
            now: options.clrsTestExecutionClock
        });

    requirePort(
        clrsTestExecutor,
        "clrsTestExecutor",
        ["execute"]
    );

    const clrsTestResultPresenter =
        options.clrsTestResultPresenter ??
        new CLRSTestResultPresenter({
            vscodeApi: vscode,
            workspace: clrsTestWorkspace
        });

    requirePort(
        clrsTestResultPresenter,
        "clrsTestResultPresenter",
        ["present"]
    );

    const clrsTestCoverageStore =
        options.clrsTestCoverageStore ??
        new CLRSTestCoverageStore();

    requirePort(
        clrsTestCoverageStore,
        "clrsTestCoverageStore",
        [
            "publish",
            "getSnapshot",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(clrsTestCoverageStore);

    const clrsTestCoveragePresenter =
        options.clrsTestCoveragePresenter ??
        new CLRSTestCoveragePresenter({
            vscodeApi: vscode,
            workspace: clrsTestWorkspace,
            coverageStore:
                clrsTestCoverageStore
        });

    requirePort(
        clrsTestCoveragePresenter,
        "clrsTestCoveragePresenter",
        [
            "present",
            "loadDetailedCoverage",
            "loadDetailedCoverageForTest"
        ]
    );

    const clrsTestRunController =
        options.clrsTestRunController ??
        new CLRSTestRunController({
            vscodeApi: vscode,
            capabilities,
            discoveryController:
                clrsTestController,
            discovery: clrsTestDiscovery,
            workspace: clrsTestWorkspace,
            executor: clrsTestExecutor,
            resultPresenter:
                clrsTestResultPresenter,
            coveragePresenter:
                clrsTestCoveragePresenter,
            coverageStore:
                clrsTestCoverageStore,
            developerLogger
        });

    requirePort(
        clrsTestRunController,
        "clrsTestRunController",
        [
            "start",
            "registerExternalSource",
            "run",
            "dispose"
        ]
    );
    lifecycle.add(clrsTestRunController);
    clrsTestRunController.start();

    const clrsTestDebugController =
        options.clrsTestDebugController ??
        new CLRSTestDebugController({
            vscodeApi: vscode,
            capabilities,
            discoveryController:
                clrsTestController,
            discovery: clrsTestDiscovery,
            workspace: clrsTestWorkspace,
            executionTraceService:
                debugExecutionTraceService,
            resultPresenter:
                clrsTestResultPresenter,
            debugType: config.debugType,
            developerLogger,
            now: options.clrsTestDebugClock
        });

    requirePort(
        clrsTestDebugController,
        "clrsTestDebugController",
        [
            "start",
            "registerExternalSource",
            "run",
            "dispose"
        ]
    );
    lifecycle.add(clrsTestDebugController);
    clrsTestDebugController.start();

    let ready = clrsTestDeclarativeReady;

    return {
        coverageStore: clrsTestCoverageStore,
        processRunner: clrsTestProcessRunner,
        executor: clrsTestExecutor,
        runtimePreparation: testRuntimePreparation,
        attachExternalSource(source) {
            if (lifecycle.disposed) { return ready; }
            clrsTestRunController.registerExternalSource(source);
            clrsTestDebugController.registerExternalSource(source);
            const attached = clrsTestController.attachExternalSource(source);
            // Un fallo de una fuente opcional no bloquea el descubrimiento declarativo.
            ready = Promise.all([ready, attached.catch(() => null)]).then(([snapshot]) => snapshot);
            return attached;
        },
        publicView() {
            return Object.freeze({
                workspace: clrsTestWorkspace,
                discovery: clrsTestDiscovery,
                controller: clrsTestController,
                executor: clrsTestExecutor,
                processRunner: clrsTestProcessRunner,
                resultPresenter: clrsTestResultPresenter,
                coveragePresenter: clrsTestCoveragePresenter,
                coverageStore: clrsTestCoverageStore,
                runController: clrsTestRunController,
                get runProfile() { return clrsTestRunController.profile; },
                debugController: clrsTestDebugController,
                get debugProfile() { return clrsTestDebugController.profile; },
                get ready() { return ready; }
            });
        }
    };
}
