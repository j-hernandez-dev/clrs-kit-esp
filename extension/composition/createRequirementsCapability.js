import { RequirementIntelligenceService, RequirementProjectService } from "../../src/api/host/requirements.js";
import { RequirementChangeMonitor } from "../adapters/RequirementChangeMonitor.js";
import { VSCodeRequirementsHost } from "../adapters/VSCodeRequirementsHost.js";
import { registerRequirementCommands } from "../commands/RequirementCommands.js";
import { registerRequirementIntelligence } from "../commands/RequirementIntelligence.js";
import { loadWebviewHtml } from "../commands/webview/WebViewContent.js";
import { RequirementsController } from "../controllers/RequirementsController.js";
import { CLRSRequirementDiagnosticsProvider } from "../providers/RequirementDiagnosticsProvider.js";
import { CLRSRequirementIntelligenceProvider } from "../providers/RequirementIntelligenceProvider.js";

/**
 * Requisitos escritos en comentarios: reúne los del proyecto, publica sus
 * avisos, ayuda a escribirlos y los muestra en una ventana.
 */
export function createRequirementsCapability(host, { sourceResolver, clrsDocumentResolver, languageServer, programReader }) {
    const { vscode, context, config, capabilities, product, presenter, performanceMonitor, developerLogger } = host;
    const { languageId } = config;
    const lifecycle = host.createScope();
    const projectService = new RequirementProjectService({
        sourceResolver, readFunctions: source => programReader.readFunctions(source)
    });
    const changeMonitor = new RequirementChangeMonitor({ vscodeApi: vscode, languageId });

    lifecycle.add(changeMonitor);

    const requirementDiagnostics = new CLRSRequirementDiagnosticsProvider({
        vscodeApi: vscode,
        projectService,
        changeMonitor,
        languageId,
        debounceMs: config.diagnosticsDebounceMs,
        developerLogger
    });

    lifecycle.add(requirementDiagnostics);
    requirementDiagnostics.start();

    const requirementIntelligence = new CLRSRequirementIntelligenceProvider({
        vscodeApi: vscode,
        intelligenceService: new RequirementIntelligenceService({ projectService }),
        languageId,
        developerLogger
    });
    const intelligence = registerRequirementIntelligence({
        vscodeApi: vscode, provider: requirementIntelligence, lifecycle, languageId
    });

    const requirementsHost = new VSCodeRequirementsHost({
        vscodeApi: vscode,
        loadWebviewHtml: (webview, extensionUri, mode) =>
            loadWebviewHtml(webview, extensionUri, vscode, { mode, performanceMonitor }),
        documentResolver: clrsDocumentResolver,
        capabilities,
        viewType: config.requirementsViewType,
        titlePrefix: config.requirementsTitlePrefix
    });
    const requirementsController = new RequirementsController({
        host: requirementsHost,
        presenter,
        projectService,
        changeMonitor,
        capabilities,
        product,
        updateDelay: config.requirementsUpdateDelay,
        performanceMonitor,
        developerLogger
    });

    lifecycle.add(requirementsController);
    // Al instalar el SDK se sabe de qué función es cada enlace.
    lifecycle.add(languageServer.onDidConnect(() => { void requirementsController.refresh(); }));

    return {
        hosts: { requirements: requirementsHost },
        controllers: { requirements: requirementsController },
        providers: { requirementDiagnostics, requirementIntelligence },
        registrations: {
            requirementIntelligence: intelligence,
            requirements: registerRequirementCommands({
                context, vscodeApi: vscode, controller: requirementsController, lifecycle
            })
        }
    };
}
