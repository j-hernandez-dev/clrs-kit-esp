import { complexityReportBuilder } from "../../src/api/host/analysis.js";
import { VSCodeDiagramHost } from "../adapters/VSCodeDiagramHost.js";
import { VSCodeComplexityReportHost } from "../adapters/VSCodeComplexityReportHost.js";
import { registerDiagramCommands } from "../commands/DiagramCommands.js";
import { registerComplexityReportCommands } from "../commands/ComplexityReportCommands.js";
import { loadWebviewHtml } from "../commands/webview/WebViewContent.js";
import { DiagramCommandController } from "../controllers/DiagramCommandController.js";
import { ComplexityReportController } from "../controllers/ComplexityReportController.js";

export function createVisualizationCapability(host, { documentAnalysisService, clrsDocumentResolver, coverageStore, resultStore,
        executionTraceService, executeDocument, stopDocument }, options) {
    const { vscode, context, config, capabilities, presenter, performanceMonitor } = host;
    const lifecycle = host.createScope();
    const htmlLoader =
        options.loadWebviewHtml ??
        (
            (webview, extensionUri, mode) =>
                loadWebviewHtml(
                    webview,
                    extensionUri,
                    vscode,
                    { mode, performanceMonitor }
                )
        );
    const diagramHost =
        options.diagramHost ??
        new VSCodeDiagramHost(
            vscode,
            htmlLoader,
            {
                ...config,
                capabilities,
                documentResolver:
                    clrsDocumentResolver
            }
        );
    const diagramController =
        options.diagramController ??
        new DiagramCommandController({
            host: diagramHost,
            capabilities,
            presenter,
            executionTraceService,
            testCoverageStore:
                coverageStore,
            testResultStore: resultStore,
            documentAnalysisService,
            // El mismo resolutor del análisis: rutas de `incluir`.
            sourceResolver: options.sourceResolver,
            executeDocument,
            stopDocument,
            developerLogger:
                options.developerLogger ??
                console,
            initialSourceDelay:
                config
                    .diagramInitialSourceDelay,
            performanceMonitor
        });

    lifecycle.add(diagramController);

    const reportBuilder =
        options.complexityReportBuilder ??
        complexityReportBuilder;
    const reportHtmlLoader =
        options.loadComplexityReportHtml ??
        (
            (webview, extensionUri, mode) =>
                loadWebviewHtml(
                    webview,
                    extensionUri,
                    vscode,
                    { mode, performanceMonitor }
                )
        );
    const complexityReportHost =
        options.complexityReportHost ??
        new VSCodeComplexityReportHost(
            vscode,
            reportHtmlLoader,
            { ...config, capabilities }
        );
    const complexityReportController =
        options.complexityReportController ??
        new ComplexityReportController({
            host:
                complexityReportHost,
            capabilities,
            product: host.product,
            presenter,
            documentAnalysisService,
            reportBuilder,
            updateDelay:
                config
                    .complexityReportUpdateDelay,
            developerLogger:
                options.developerLogger ??
                console,
            performanceMonitor
        });

    lifecycle.add(
        complexityReportController
    );

    const diagramRegistration =
        registerDiagramCommands(
            context,
            {
                vscodeApi: vscode,
                controller:
                    diagramController,
                lifecycle
            }
        );
    const complexityReportRegistration =
        registerComplexityReportCommands(
            context,
            {
                vscodeApi: vscode,
                controller:
                    complexityReportController,
                lifecycle
            }
        );

    return {
        hosts: { diagram: diagramHost, complexityReport: complexityReportHost },
        controllers: { diagram: diagramController, complexityReport: complexityReportController },
        registrations: { diagram: diagramRegistration, complexityReport: complexityReportRegistration }
    };
}
