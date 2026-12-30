import {
    LanguageDiagnosticsService,
    MemoryDiagnosticsService,
    SemanticCallDiagnosticsService,
    DocumentAnalysisService,
    LanguageIntelligenceService,
    SemanticTokenService,
    RenameService,
    CLRSFormatter,
    CLRSCorrectionExplanationPlanner,
    CLRSCorrectionPlanner
} from "../../../src/api/host/language.js";
import { TestDiagnosticsService } from "../../../src/api/host/testing.js";
import { VSCodeClrsDocumentResolver } from "../../../extension/adapters/VSCodeClrsDocumentResolver.js";
import { IncludeDependencyMonitor } from "../../../extension/adapters/IncludeDependencyMonitor.js";
import { trackDisposable } from "../../../extension/application/DisposableStore.js";
import { registerIncludePaths } from "../commands/IncludePaths.js";
import { registerLanguageNavigation } from "../commands/LanguageNavigation.js";
import { registerLanguageRefactoring } from "../commands/LanguageRefactoring.js";
import { registerLanguageFormatting } from "../commands/LanguageFormatting.js";
import { registerLanguageCorrections } from "../commands/LanguageCorrections.js";
import { registerLanguageIntelligence } from "../commands/LanguageIntelligence.js";
import { registerSemanticTokens } from "../commands/SemanticTokens.js";
import { CLRSCodeLensProvider } from "../../../extension/providers/CodeLensProvider.js";
import { CLRSLanguageIntelligenceProvider } from "../providers/LanguageIntelligenceProvider.js";
import { CLRSCostDecorator } from "../../../extension/providers/DecoratorProvider.js";
import { CLRSStaticDiagnosticsProvider } from "../providers/StaticDiagnosticsProvider.js";
import { CLRSSymbolNavigationProvider } from "../providers/SymbolNavigationProvider.js";
import { CLRSCallHierarchyProvider } from "../providers/CallHierarchyProvider.js";
import { CLRSSemanticTokensProvider } from "../providers/SemanticTokensProvider.js";
import { CLRSRenameProvider } from "../providers/RenameProvider.js";
import { CLRSDocumentFormattingProvider } from "../providers/FormattingProvider.js";
import { CLRSCodeActionProvider } from "../providers/CodeActionProvider.js";
import { CLRSIncludePathProvider } from "../providers/IncludePathProvider.js";
import { createViewState } from "../../../extension/providers/ViewState.js";

/** Lo que el editor ofrece sobre un programa: avisos, navegación, ayuda, formato, correcciones y costo. */
export function createLanguageCapability(host, { compilationService, sourceResolver }) {
    const { vscode, config, performanceMonitor, developerLogger, presenter } = host;
    const { languageId } = config;
    const lifecycle = host.createScope();
    const own = resource => trackDisposable(lifecycle, resource);

    // Todos los proveedores comparten el mismo análisis de cada documento.
    const diagnosticsService = new LanguageDiagnosticsService({
        languageAnalysis: compilationService.languageAnalysis, sourceResolver
    });
    const documentAnalysisService = own(new DocumentAnalysisService({
        languageDiagnosticsService: diagnosticsService,
        analyzeCost: (ast, { semanticModel }) => compilationService.analyzeCostAST(ast, semanticModel),
        maximumSnapshots: config.maximumAnalysisSnapshots,
        performanceMonitor
    }));

    own(new IncludeDependencyMonitor({ vscodeApi: vscode, documentAnalysisService }).start());

    const callGraphDiagnosticsService = new SemanticCallDiagnosticsService();
    const testDiagnosticsService = new TestDiagnosticsService();
    const memoryDiagnosticsService = new MemoryDiagnosticsService();
    const languageIntelligenceService = new LanguageIntelligenceService({ sourceResolver });
    const semanticTokenService = new SemanticTokenService({ sourceResolver });
    const renameService = new RenameService({ sourceResolver });
    const formatter = new CLRSFormatter();
    const correctionPlanner = new CLRSCorrectionPlanner();
    const correctionExplanationPlanner = new CLRSCorrectionExplanationPlanner();

    const viewState = createViewState(config.initialShowCost);
    const clrsDocumentResolver = own(new VSCodeClrsDocumentResolver(vscode, languageId));
    const shared = { vscodeApi: vscode, documentAnalysisService, languageId, developerLogger };
    const providers = {
        codeLens: own(new CLRSCodeLensProvider({ ...shared, viewState })),
        costDecorator: own(new CLRSCostDecorator({ ...shared, viewState })),
        staticDiagnostics: own(new CLRSStaticDiagnosticsProvider({
            ...shared, diagnosticsService, debounceMs: config.diagnosticsDebounceMs,
            derivedDiagnosticsServices: [callGraphDiagnosticsService, testDiagnosticsService, memoryDiagnosticsService]
        })),
        symbolNavigation: own(new CLRSSymbolNavigationProvider(shared)),
        callHierarchy: own(new CLRSCallHierarchyProvider(shared)),
        intelligence: own(new CLRSLanguageIntelligenceProvider({
            ...shared, intelligenceService: languageIntelligenceService, viewState
        })),
        semanticTokens: own(new CLRSSemanticTokensProvider({ ...shared, semanticTokenService })),
        rename: own(new CLRSRenameProvider({ ...shared, renameService })),
        formatting: own(new CLRSDocumentFormattingProvider({ ...shared, formatter })),
        codeActions: own(new CLRSCodeActionProvider({
            ...shared, correctionPlanner, explanationPlanner: correctionExplanationPlanner,
            derivedDiagnosticsServices: [memoryDiagnosticsService]
        })),
        includePaths: own(new CLRSIncludePathProvider({ vscodeApi: vscode, sourceResolver, languageId, developerLogger }))
    };

    providers.staticDiagnostics.start();
    // Los nombres de los parámetros pueden venir de un archivo incluido que cambió.
    own(documentAnalysisService.onDidInvalidate(() => providers.intelligence.refreshInlayHints()));

    const target = { vscodeApi: vscode, lifecycle, languageId };
    const registrations = {
        navigation: registerLanguageNavigation({
            ...target, provider: providers.symbolNavigation, callHierarchyProvider: providers.callHierarchy
        }),
        includePaths: registerIncludePaths({ ...target, provider: providers.includePaths }),
        intelligence: registerLanguageIntelligence({ ...target, provider: providers.intelligence, viewState, presenter }),
        semanticTokens: registerSemanticTokens({ ...target, provider: providers.semanticTokens }),
        refactoring: registerLanguageRefactoring({ ...target, provider: providers.rename }),
        formatting: registerLanguageFormatting({ ...target, provider: providers.formatting }),
        corrections: registerLanguageCorrections({ ...target, provider: providers.codeActions })
    };

    return {
        documentAnalysisService,
        clrsDocumentResolver,
        viewState,
        costPresentation: { viewState, codeLensProvider: providers.codeLens, costDecorator: providers.costDecorator },
        services: {
            diagnosticsService, callGraphDiagnosticsService, testDiagnosticsService, memoryDiagnosticsService, documentAnalysisService,
            languageIntelligenceService, semanticTokenService, renameService, formatter,
            correctionPlanner, correctionExplanationPlanner
        },
        providers,
        registrations
    };
}
