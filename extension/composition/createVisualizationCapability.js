import { complexityReportBuilder } from "../../src/api/host/analysis.js";
import { VSCodeDiagramHost } from "../adapters/VSCodeDiagramHost.js";
import { VSCodeComplexityReportHost } from "../adapters/VSCodeComplexityReportHost.js";
import { trackDisposable } from "../application/DisposableStore.js";
import { registerDiagramCommands } from "../commands/DiagramCommands.js";
import { registerComplexityReportCommands } from "../commands/ComplexityReportCommands.js";
import { loadWebviewHtml } from "../commands/webview/WebViewContent.js";
import { DiagramCommandController } from "../controllers/DiagramCommandController.js";
import { ComplexityReportController } from "../controllers/ComplexityReportController.js";

/** El diagrama y el informe de complejidad del programa en uso. */
export function createVisualizationCapability(host, {
    sdk, documentAnalysisService, programReader, clrsDocumentResolver, coverageStore, resultStore, executionTraceService,
    executeDocument, stopDocument, sourceResolver
}, options = {}) {
    const { vscode, context, config, capabilities, presenter, performanceMonitor, developerLogger, product } = host;
    const lifecycle = host.createScope();
    const own = resource => trackDisposable(lifecycle, resource);
    const loadHtml = (webview, extensionUri, mode) => loadWebviewHtml(webview, extensionUri, vscode, { mode, performanceMonitor });
    const hostOptions = { ...config, capabilities, documentResolver: clrsDocumentResolver };
    const hosts = {
        diagram: new VSCodeDiagramHost(vscode, options.loadWebviewHtml ?? loadHtml, hostOptions),
        complexityReport: new VSCodeComplexityReportHost(vscode, options.loadComplexityReportHtml ?? loadHtml, hostOptions)
    };
    const shared = {
        capabilities, presenter, documentAnalysisService, programReader, sourceResolver, developerLogger, performanceMonitor
    };
    const controllers = {
        diagram: own(new DiagramCommandController({
            ...shared,
            host: hosts.diagram,
            executionTraceService,
            testCoverageStore: coverageStore,
            testResultStore: resultStore,
            executeDocument,
            stopDocument,
            initialSourceDelay: config.diagramInitialSourceDelay
        })),
        complexityReport: own(new ComplexityReportController({
            ...shared,
            host: hosts.complexityReport,
            product,
            reportBuilder: complexityReportBuilder,
            updateDelay: config.complexityReportUpdateDelay
        }))
    };

    return {
        hosts,
        controllers,
        registrations: {
            diagram: registerDiagramCommands(context, { vscodeApi: vscode, controller: controllers.diagram, sdk, lifecycle }),
            complexityReport: registerComplexityReportCommands(context, {
                vscodeApi: vscode, controller: controllers.complexityReport, sdk, lifecycle
            })
        }
    };
}
