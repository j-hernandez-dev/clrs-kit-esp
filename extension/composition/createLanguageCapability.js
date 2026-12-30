import { DocumentAnalysisService } from "../../src/api/host/language.js";
import { VSCodeClrsDocumentResolver } from "../adapters/VSCodeClrsDocumentResolver.js";
import { trackDisposable } from "../application/DisposableStore.js";
import { registerLanguageCommands } from "../commands/LanguageCommands.js";
import { LanguageFeatures } from "../language/LanguageFeatures.js";
import { LanguageServer } from "../language/LanguageServer.js";
import { SdkProgramReader } from "../language/SdkProgramReader.js";
import { CLRSCodeLensProvider } from "../providers/CodeLensProvider.js";
import { CLRSCostDecorator } from "../providers/DecoratorProvider.js";
import { createViewState } from "../providers/ViewState.js";

/**
 * Lo que el editor ofrece sobre un programa. Los avisos, la navegación, las sugerencias, el formato y
 * las correcciones los da CLRS SDK. También lee los programas: de su árbol salen el costo, el diagrama y el
 * informe de complejidad, que comparten un mismo análisis.
 */
export function createLanguageCapability(host, { compilationService, sdk }) {
    const { vscode, config, performanceMonitor, developerLogger, presenter } = host;
    const { languageId } = config;
    const lifecycle = host.createScope();
    const own = resource => trackDisposable(lifecycle, resource);

    const server = own(new LanguageServer({ vscodeApi: vscode, sdk, languageId, logger: developerLogger }));
    const programReader = new SdkProgramReader(server);
    const documentAnalysisService = own(new DocumentAnalysisService({
        languageDiagnosticsService: programReader,
        analyzeCost: (ast, { semanticModel }) => compilationService.analyzeCostAST(ast, semanticModel),
        maximumSnapshots: config.maximumAnalysisSnapshots,
        performanceMonitor
    }));

    // Lo que contestó otro servidor, o antes de que cambiara un archivo incluido, ya no vale.
    own(server.onDidConnect(() => { documentAnalysisService.invalidateDocuments(); }));
    own(server.onDidChangeProgram(uri => { documentAnalysisService.invalidateDocuments([uri]); }));
    own(vscode.workspace.onDidCloseTextDocument(document => { documentAnalysisService.invalidateDocument(document); }));

    const viewState = createViewState(config.initialShowCost);
    const clrsDocumentResolver = own(new VSCodeClrsDocumentResolver(vscode, languageId));
    const shared = { vscodeApi: vscode, documentAnalysisService, languageId, developerLogger };
    const providers = {
        codeLens: own(new CLRSCodeLensProvider({ ...shared, viewState })),
        costDecorator: own(new CLRSCostDecorator({ ...shared, viewState }))
    };
    const features = own(new LanguageFeatures({ vscodeApi: vscode, server, languageId, viewState, logger: developerLogger }));

    registerLanguageCommands({ vscodeApi: vscode, sdk, features, viewState, presenter, lifecycle });

    return {
        documentAnalysisService,
        clrsDocumentResolver,
        viewState,
        server,
        programReader,
        /** Termina cuando se sabe si hay un CLRS SDK y sus ayudas están disponibles. */
        ready: server.start(),
        costPresentation: { viewState, codeLensProvider: providers.codeLens, costDecorator: providers.costDecorator },
        providers
    };
}
