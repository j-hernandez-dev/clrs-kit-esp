import { DocumentAnalysisService, LanguageDiagnosticsService } from "../../src/api/host/language.js";
import { IncludeDependencyMonitor } from "../adapters/IncludeDependencyMonitor.js";
import { VSCodeClrsDocumentResolver } from "../adapters/VSCodeClrsDocumentResolver.js";
import { trackDisposable } from "../application/DisposableStore.js";
import { registerLanguageCommands } from "../commands/LanguageCommands.js";
import { LanguageFeatures } from "../language/LanguageFeatures.js";
import { LanguageServer } from "../language/LanguageServer.js";
import { CLRSCodeLensProvider } from "../providers/CodeLensProvider.js";
import { CLRSCostDecorator } from "../providers/DecoratorProvider.js";
import { createViewState } from "../providers/ViewState.js";

/**
 * Lo que el editor ofrece sobre un programa. Los avisos, la navegación, las sugerencias, el formato y
 * las correcciones los da CLRS SDK. El costo sale del análisis propio de la extensión, que comparten
 * el diagrama y el informe de complejidad.
 */
export function createLanguageCapability(host, { compilationService, sourceResolver, sdk }) {
    const { vscode, config, performanceMonitor, developerLogger, presenter } = host;
    const { languageId } = config;
    const lifecycle = host.createScope();
    const own = resource => trackDisposable(lifecycle, resource);

    const documentAnalysisService = own(new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({
            languageAnalysis: compilationService.languageAnalysis, sourceResolver
        }),
        analyzeCost: (ast, { semanticModel }) => compilationService.analyzeCostAST(ast, semanticModel),
        maximumSnapshots: config.maximumAnalysisSnapshots,
        performanceMonitor
    }));

    own(new IncludeDependencyMonitor({ vscodeApi: vscode, documentAnalysisService }).start());
    own(vscode.workspace.onDidCloseTextDocument(document => { documentAnalysisService.invalidateDocument(document); }));

    const viewState = createViewState(config.initialShowCost);
    const clrsDocumentResolver = own(new VSCodeClrsDocumentResolver(vscode, languageId));
    const shared = { vscodeApi: vscode, documentAnalysisService, languageId, developerLogger };
    const providers = {
        codeLens: own(new CLRSCodeLensProvider({ ...shared, viewState })),
        costDecorator: own(new CLRSCostDecorator({ ...shared, viewState }))
    };
    const server = own(new LanguageServer({ vscodeApi: vscode, sdk, languageId, logger: developerLogger }));
    const features = own(new LanguageFeatures({ vscodeApi: vscode, server, languageId, viewState, logger: developerLogger }));

    registerLanguageCommands({ vscodeApi: vscode, sdk, features, viewState, presenter, lifecycle });

    return {
        documentAnalysisService,
        clrsDocumentResolver,
        viewState,
        server,
        /** Termina cuando se sabe si hay un CLRS SDK y sus ayudas están disponibles. */
        ready: server.start(),
        costPresentation: { viewState, codeLensProvider: providers.codeLens, costDecorator: providers.costDecorator },
        providers
    };
}
