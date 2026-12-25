import path from "node:path";
import {
    GenerateJavaScriptUseCase,
    CompilationService,
    ExecutionTraceService
} from "../../src/api/host/execution.js";
import { AnalyzeCostUseCase } from "../../src/api/host/analysis.js";
import { applicationSuccess, requirePort } from "../../src/api/shared/application.js";
import { VSCodeCodeHost } from "../adapters/VSCodeCodeHost.js";
import { VSCodeDebugHost } from "../adapters/VSCodeDebugHost.js";
import { registerCodeCommands } from "../commands/CodeCommands.js";
import { registerDebugCommands } from "../commands/DebugCommands.js";
import { CodeCommandController } from "../controllers/CodeCommandController.js";
import { DebugCommandController } from "../controllers/DebugCommandController.js";
import { CLRSDebugAdapterFactory } from "../debug/CLRSDebugAdapterFactory.js";
import { CLRSDebugSources } from "../debug/CLRSDebugSources.js";
import { CLRSDebugConfigurationProvider } from "../debug/CLRSDebugConfigurationProvider.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { TestDebugger } from "../testing/TestDebugger.js";

export function createExecutionCapability(host, { compilation, sourceResolver, clrsDocumentResolver, costPresentation, debugTests }, options) {
    const { vscode, context, config, capabilities, presenter } = host;
    const lifecycle = host.createScope();
    const { generateJavaScriptUseCase } = compilation;
    const { viewState, codeLensProvider, costDecorator } = costPresentation;

    const executionTraceService =
        options.executionTraceService ??
        new ExecutionTraceService({
            maxSteps:
                options.executionTraceLimit
        });

    requirePort(
        executionTraceService,
        "executionTraceService",
        [
            "start",
            "accept",
            "cancel",
            "requestCancellation",
            "getSnapshot",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(executionTraceService);
    const debugExecutionTraceService =
        options.debugExecutionTraceService ??
        new ExecutionTraceService({
            parallel: true,
            maxSteps:
                options.executionTraceLimit,
            traceIdPrefix:
                "debug-execution"
        });

    requirePort(
        debugExecutionTraceService,
        "debugExecutionTraceService",
        [
            "start",
            "accept",
            "cancel",
            "requestCancellation",
            "getSnapshot",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(
        debugExecutionTraceService
    );

    const codeHost =
        options.codeHost ??
        new VSCodeCodeHost(
            vscode,
            config,
            {
                executionTraceService,
                documentResolver:
                    clrsDocumentResolver,
                capabilities,
                logger:
                    options.developerLogger ??
                    console
            }
        );

    lifecycle.add(codeHost);
    const debugCodeHost =
        options.debugCodeHost ??
        new VSCodeCodeHost(
            vscode,
            config,
            {
                executionTraceService:
                    debugExecutionTraceService,
                documentResolver:
                    clrsDocumentResolver,
                capabilities,
                logger:
                    options.developerLogger ??
                    console
            }
        );

    lifecycle.add(debugCodeHost);

    const codeController =
        options.codeController ??
        new CodeCommandController({
            host: codeHost,
            capabilities,
            presenter,
            generateJavaScriptUseCase,
            path:
                options.path ?? path,
            cliEntryRelativePath:
                config
                    .cliEntryRelativePath
        });
    const debugHost =
        options.debugHost ??
        new VSCodeDebugHost(
            vscode,
            config.languageId,
            clrsDocumentResolver
        );
    const testDebugger = new TestDebugger({
        vscodeApi: vscode, traceService: debugExecutionTraceService, debugType: config.debugType, developerLogger: host.developerLogger
    });

    lifecycle.add(testDebugger);

    const debugController =
        options.debugController ??
        new DebugCommandController({
            host: debugHost,
            debugTests,
            capabilities,
            presenter,
            debugType:
                config.debugType,
            debugName:
                config.debugName
        });
    const debugConfigurationProvider =
        options
            .debugConfigurationProvider ??
        new CLRSDebugConfigurationProvider({
            host: debugHost,
            debugTests,
            capabilities,
            presenter,
            debugType:
                config.debugType,
            debugName:
                config.debugName
        });
    const debugAdapterFactory =
        options.debugAdapterFactory ??
        new CLRSDebugAdapterFactory({
            vscodeApi: vscode,
            executionTraceService:
                debugExecutionTraceService,
            logger:
                options.developerLogger ??
                console,
            // Un programa se guarda y se lee del disco. Las pruebas ejecutan lo que se ve en el editor.
            createDebugSources:
                (program, { isTestRun }) => new CLRSDebugSources(
                    program,
                    { resolver: isTestRun ? sourceResolver : sourceResolver?.saved }
                ),
            launchProgram:
                (configuration, debugOwner) => {
                    capabilities.require(WorkspaceCapability.DEBUG_PROGRAM);
                    if (configuration.__clrsTests != null) {
                        return testDebugger.launch(configuration, debugOwner);
                    }
                    return debugCodeHost.runCli(
                        path.join(
                            context.extensionPath,
                            config
                                .cliEntryRelativePath
                        ),
                        configuration.program,
                        {
                            debug: true,
                            breakpoints:
                                configuration
                                    .__clrsBreakpoints,
                            stopOnEntry:
                                configuration
                                    .stopOnEntry,
                            documentVersion:
                                configuration
                                    .__clrsDocumentVersion,
                            debugOwner
                        }
                    );
                }
        });

    lifecycle.add(debugAdapterFactory);

    const codeRegistration =
        registerCodeCommands(
            context,
            {
                vscodeApi: vscode,
                controller:
                    codeController,
                codeLensProvider,
                costDecorator,
                viewState,
                lifecycle,
                config
            }
        );

    const debugRegistration =
        registerDebugCommands({
            vscodeApi: vscode,
            controller:
                debugController,
            configurationProvider:
                debugConfigurationProvider,
            adapterFactory:
                debugAdapterFactory,
            lifecycle,
            debugType:
                config.debugType
        });

    return {
        executionTraceService,
        debugExecutionTraceService,
        testDebugger,
        executeDocument: (document, isCurrent) => codeController.runDocument(context.extensionPath, document, { isCurrent }),
        stopDocument: document => typeof document.filePath === "string" && document.filePath
            ? codeController.stopProgram(document.filePath) : applicationSuccess({ stopped: false }),
        hosts: { code: codeHost, debugCode: debugCodeHost, debug: debugHost },
        controllers: { code: codeController, debug: debugController },
        providers: { debugConfiguration: debugConfigurationProvider, debugAdapterFactory },
        registrations: { code: codeRegistration, debugging: debugRegistration }
    };
}

export function createCompilationServices(options) {
    const compilationService =
        options.compilationService ??
        new CompilationService(
            options.sourceResolver == null ? {} : { sourceResolver: options.sourceResolver }
        );
    const generateJavaScriptUseCase =
        options
            .generateJavaScriptUseCase ??
        new GenerateJavaScriptUseCase({
            compilationService
        });
    const analyzeCostUseCase =
        options.analyzeCostUseCase ??
        new AnalyzeCostUseCase({
            compilationService
        });
    return { compilationService, generateJavaScriptUseCase, analyzeCostUseCase };
}
