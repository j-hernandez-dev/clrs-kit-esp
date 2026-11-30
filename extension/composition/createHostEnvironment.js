import { requireFunction, requireObject, requirePort } from "../../src/api/shared/application.js";
import { RuntimePerformanceMonitor } from "../../src/api/host/execution.js";
import { DisposableStore } from "../application/DisposableStore.js";
import { createExtensionConfiguration } from "../config/ExtensionConfiguration.js";
import { VSCodeNotificationPresenter } from "../presenters/VSCodeNotificationPresenter.js";
import { createWorkspaceCapabilities } from "../security/WorkspaceCapabilities.js";

const HOST_PORTS = {
    commands: ["registerCommand", "executeCommand"],
    debug: [
        "startDebugging", "stopDebugging", "onDidStartDebugSession", "onDidTerminateDebugSession",
        "registerDebugConfigurationProvider", "registerDebugAdapterDescriptorFactory"
    ],
    languages: [
        "registerCodeLensProvider", "createDiagnosticCollection", "registerDocumentSymbolProvider",
        "registerDefinitionProvider", "registerReferenceProvider", "registerCallHierarchyProvider",
        "registerCompletionItemProvider", "registerHoverProvider", "registerSignatureHelpProvider",
        "registerInlayHintsProvider", "registerDocumentSemanticTokensProvider", "registerRenameProvider",
        "registerDocumentFormattingEditProvider", "registerCodeActionsProvider"
    ],
    window: [
        "showInformationMessage", "showErrorMessage", "createWebviewPanel", "createTextEditorDecorationType",
        "onDidChangeActiveTextEditor", "onDidChangeVisibleTextEditors"
    ],
    workspace: [
        "findFiles", "createFileSystemWatcher", "onDidOpenTextDocument", "onDidChangeTextDocument",
        "onDidSaveTextDocument", "onDidCloseTextDocument", "getWorkspaceFolder"
    ],
    tests: ["createTestController"],
    Uri: ["file", "joinPath"]
};

export function createHostEnvironment(options) {
    const vscode = requireObject(options.vscodeApi, "vscodeApi");
    const context = requireObject(options.context, "extensionContext");
    for (const [key, methods] of Object.entries(HOST_PORTS)) {
        requirePort(vscode[key], "vscodeApi." + key, methods);
    }
    requirePort(vscode.workspace.fs, "vscodeApi.workspace.fs", ["readFile", "stat"]);
    requireObject(vscode.TestRunProfileKind, "vscodeApi.TestRunProfileKind");
    for (const key of ["DebugAdapterInlineImplementation", "TestMessage", "Location", "Range", "EventEmitter"]) {
        requireFunction(vscode[key], "vscodeApi." + key);
    }
    requirePort(context.subscriptions, "extensionContext.subscriptions", ["push"]);
    requirePort(context.globalState, "extensionContext.globalState", ["get", "update"]);
    requirePort(context.secrets, "extensionContext.secrets", ["get", "store", "delete"]);

    const config = createExtensionConfiguration(options.config);
    const lifecycle = requirePort(options.lifecycle ?? new DisposableStore(), "extensionLifecycle", ["add", "dispose"]);
    const developerLogger = options.developerLogger ?? console;
    const performanceMonitor = requirePort(options.performanceMonitor ?? new RuntimePerformanceMonitor(),
        "performanceMonitor", ["now", "record", "measure", "getSnapshot", "dispose"]);
    const presenter = options.presenter ?? new VSCodeNotificationPresenter(vscode.window, { developerLogger });

    const host = Object.freeze({
        vscode,
        context: Object.freeze({
            extensionPath: context.extensionPath,
            extensionUri: context.extensionUri
        }),
        config,
        lifecycle,
        developerLogger,
        performanceMonitor,
        presenter,
        capabilities: createWorkspaceCapabilities(vscode.workspace),
        createScope() {
            // El padre recibe el ámbito antes del primer registro, también en
            // el caso de que la construcción de la capacidad se interrumpa.
            const scope = new DisposableStore();
            lifecycle.add(scope);
            return scope;
        }
    });
    return {
        host,
        subscriptions: context.subscriptions,
        brokerStorage: Object.freeze({ globalState: context.globalState, secrets: context.secrets })
    };
}
