import { CompilationService, ExecutionTraceService, GenerateJavaScriptUseCase } from "../../src/api/host/execution.js";
import { applicationSuccess } from "../../src/api/shared/application.js";
import { VSCodeCodeHost } from "../adapters/VSCodeCodeHost.js";
import { VSCodeDebugHost } from "../adapters/VSCodeDebugHost.js";
import { VSCodeProgramRunner } from "../adapters/VSCodeProgramRunner.js";
import { trackDisposable } from "../application/DisposableStore.js";
import { registerCodeCommands } from "../commands/CodeCommands.js";
import { registerDebugCommands } from "../commands/DebugCommands.js";
import { CodeCommandController } from "../controllers/CodeCommandController.js";
import { DebugCommandController } from "../controllers/DebugCommandController.js";
import { CLRSDebugAdapterFactory } from "../debug/CLRSDebugAdapterFactory.js";
import { CLRSDebugConfigurationProvider } from "../debug/CLRSDebugConfigurationProvider.js";

/** Ejecutar, exportar y depurar: comandos, terminales y pasos de cada programa. */
export function createExecutionCapability(host, {
    sdk, compilation: { generateJavaScriptUseCase }, clrsDocumentResolver, costPresentation, debugTests
}) {
    const { vscode, config, capabilities, presenter } = host;
    const { debugType, debugName } = config;
    const lifecycle = host.createScope();
    const own = resource => trackDisposable(lifecycle, resource);

    const executionTraceService = own(new ExecutionTraceService());
    const codeHost = own(new VSCodeCodeHost(vscode, config, { documentResolver: clrsDocumentResolver }));
    const programRunner = own(new VSCodeProgramRunner(vscode, {
        capabilities, terminalName: config.terminalName, traceService: executionTraceService,
        onProblem: message => presenter.error(message)
    }));
    const debugHost = new VSCodeDebugHost(vscode, clrsDocumentResolver);

    const codeController = new CodeCommandController({
        host: codeHost, sdk, runner: programRunner, capabilities, presenter, generateJavaScriptUseCase
    });
    const debugOptions = { host: debugHost, sdk, debugTests, capabilities, presenter, debugType, debugName };
    const debugController = new DebugCommandController(debugOptions);
    const debugConfigurationProvider = new CLRSDebugConfigurationProvider(debugOptions);
    const debugAdapterFactory = new CLRSDebugAdapterFactory({ vscodeApi: vscode, sdk });

    return {
        executionTraceService,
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

/** Los servicios que comparten el editor y la ejecución. */
export function createCompilationServices({ sourceResolver }) {
    const compilationService = new CompilationService({ sourceResolver });

    return {
        compilationService,
        generateJavaScriptUseCase: new GenerateJavaScriptUseCase({ compilationService })
    };
}
