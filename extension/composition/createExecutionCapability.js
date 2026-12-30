import path from "node:path";
import {
    GenerateJavaScriptUseCase,
    CompilationService,
    ExecutionTraceService,
    removeAbandonedRunFiles
} from "../../src/api/host/execution.js";
import { applicationSuccess } from "../../src/api/shared/application.js";
import { VSCodeCodeHost } from "../adapters/VSCodeCodeHost.js";
import { VSCodeDebugHost } from "../adapters/VSCodeDebugHost.js";
import { VSCodeDebugTerminals } from "../adapters/VSCodeDebugTerminals.js";
import { VSCodeProgramRunner } from "../adapters/VSCodeProgramRunner.js";
import { VSCodeSdkHost } from "../adapters/VSCodeSdkHost.js";
import { trackDisposable } from "../application/DisposableStore.js";
import { registerCodeCommands } from "../commands/CodeCommands.js";
import { registerDebugCommands } from "../commands/DebugCommands.js";
import { CodeCommandController } from "../controllers/CodeCommandController.js";
import { DebugCommandController } from "../controllers/DebugCommandController.js";
import { CLRSDebugAdapterFactory } from "../debug/CLRSDebugAdapterFactory.js";
import { CLRSDebugSources } from "../debug/CLRSDebugSources.js";
import { CLRSDebugConfigurationProvider } from "../debug/CLRSDebugConfigurationProvider.js";
import { SdkLocator } from "../sdk/SdkLocator.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { TestDebugger } from "../testing/TestDebugger.js";

// Al abrir VS Code hay cosas más urgentes que limpiar.
const CLEANUP_DELAY_MS = 10_000;

/** Ejecutar, exportar y depurar: comandos, terminales, trazas y sesiones DAP. */
export function createExecutionCapability(host, {
    compilation: { generateJavaScriptUseCase }, sourceResolver, clrsDocumentResolver, costPresentation, debugTests
}, options = {}) {
    const { vscode, context, config, capabilities, presenter, developerLogger } = host;
    const { debugType, debugName } = config;
    const lifecycle = host.createScope();
    const own = resource => trackDisposable(lifecycle, resource);
    const cliEntryPath = path.join(context.extensionPath, config.cliEntryRelativePath);

    // Ejecutar y depurar a la vez no mezcla sus trazas ni sus terminales.
    const executionTraceService = own(new ExecutionTraceService());
    const debugExecutionTraceService = own(new ExecutionTraceService({ parallel: true, traceIdPrefix: "debug-execution" }));
    const codeHost = own(new VSCodeCodeHost(vscode, config, { documentResolver: clrsDocumentResolver }));
    const sdk = createSdk(host);
    const programRunner = own(new VSCodeProgramRunner(vscode, {
        capabilities, terminalName: config.terminalName, traceService: executionTraceService,
        onProblem: message => presenter.error(message)
    }));
    const debugTerminals = own(new VSCodeDebugTerminals(vscode, {
        capabilities, terminalName: config.terminalName, executionTraceService: debugExecutionTraceService, logger: developerLogger
    }));
    const debugHost = new VSCodeDebugHost(vscode, clrsDocumentResolver);
    const testDebugger = own(new TestDebugger({
        vscodeApi: vscode, traceService: debugExecutionTraceService, debugType, developerLogger
    }));

    const cleanup = setTimeout(() => { void (options.removeAbandonedRunFiles ?? removeAbandonedRunFiles)(); }, CLEANUP_DELAY_MS);
    cleanup.unref?.();
    own({ dispose: () => clearTimeout(cleanup) });

    const codeController = new CodeCommandController({
        host: codeHost, sdk, runner: programRunner, capabilities, presenter, generateJavaScriptUseCase
    });
    const debugOptions = { host: debugHost, debugTests, capabilities, presenter, debugType, debugName };
    const debugController = new DebugCommandController(debugOptions);
    const debugConfigurationProvider = new CLRSDebugConfigurationProvider(debugOptions);
    const debugAdapterFactory = own(options.debugAdapterFactory ?? new CLRSDebugAdapterFactory({
        vscodeApi: vscode,
        executionTraceService: debugExecutionTraceService,
        logger: developerLogger,
        // Un programa se guarda y se lee del disco. Las pruebas ejecutan lo que se ve en el editor.
        createDebugSources: (program, { isTestRun }) =>
            new CLRSDebugSources(program, { resolver: isTestRun ? sourceResolver : sourceResolver.saved }),
        launchProgram(configuration, debugOwner) {
            capabilities.require(WorkspaceCapability.DEBUG_PROGRAM);

            return configuration.__clrsTests != null
                ? testDebugger.launch(configuration, debugOwner)
                : debugTerminals.launch(cliEntryPath, configuration.program, {
                    breakpoints: configuration.__clrsBreakpoints,
                    stopOnEntry: configuration.stopOnEntry,
                    documentVersion: configuration.__clrsDocumentVersion,
                    debugOwner
                });
        }
    }));

    return {
        executionTraceService,
        debugExecutionTraceService,
        testDebugger,
        executeDocument: (document, isCurrent) => codeController.runDocument(document, { isCurrent }),
        stopDocument: ({ filePath }) => filePath ? codeController.stopProgram(filePath) : applicationSuccess({ stopped: false }),
        hosts: { code: codeHost, debug: debugHost },
        controllers: { code: codeController, debug: debugController },
        providers: { debugConfiguration: debugConfigurationProvider, debugAdapterFactory },
        registrations: {
            code: registerCodeCommands({ vscodeApi: vscode, controller: codeController, ...costPresentation, lifecycle, config }),
            debugging: registerDebugCommands({
                vscodeApi: vscode, controller: debugController, configurationProvider: debugConfigurationProvider,
                adapterFactory: debugAdapterFactory, lifecycle, debugType
            })
        }
    };
}

/** CLRS SDK, instalado aparte: dónde está y qué decir si no se puede usar. */
function createSdk({ vscode, context, config, developerLogger }) {
    const sdkHost = new VSCodeSdkHost(vscode, {
        downloadUrl: config.sdkDownloadUrl, terminalEnvironment: context.terminalEnvironment, logger: developerLogger
    });
    const locator = new SdkLocator({ readFolder: () => sdkHost.readFolder() });

    return Object.freeze({
        async find() {
            const sdk = await locator.find();

            sdkHost.addToTerminals(sdk);

            return sdk;
        },
        explain: error => sdkHost.explain(error)
    });
}

/** Los servicios que comparten el editor y la ejecución. */
export function createCompilationServices({ sourceResolver }) {
    const compilationService = new CompilationService({ sourceResolver });

    return {
        compilationService,
        generateJavaScriptUseCase: new GenerateJavaScriptUseCase({ compilationService })
    };
}
