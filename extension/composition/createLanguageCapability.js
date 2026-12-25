import { requirePort } from "../../src/api/shared/application.js";
import {
    LanguageDiagnosticsService,
    SemanticCallDiagnosticsService,
    DocumentAnalysisService,
    LanguageIntelligenceService,
    SemanticTokenService,
    RenameService,
    CLRSFormatter,
    CLRSCorrectionExplanationPlanner,
    CLRSCorrectionPlanner
} from "../../src/api/host/language.js";
import { TestDiagnosticsService } from "../../src/api/host/testing.js";
import { VSCodeClrsDocumentResolver } from "../adapters/VSCodeClrsDocumentResolver.js";
import { VSCodeSourceResolver } from "../adapters/VSCodeSourceResolver.js";
import { IncludeDependencyMonitor } from "../adapters/IncludeDependencyMonitor.js";
import { registerLanguageNavigation } from "../commands/LanguageNavigation.js";
import { registerLanguageRefactoring } from "../commands/LanguageRefactoring.js";
import { registerLanguageFormatting } from "../commands/LanguageFormatting.js";
import { registerLanguageCorrections } from "../commands/LanguageCorrections.js";
import { registerLanguageIntelligence } from "../commands/LanguageIntelligence.js";
import { registerSemanticTokens } from "../commands/SemanticTokens.js";
import { CLRSCodeLensProvider } from "../providers/CodeLensProvider.js";
import { CLRSLanguageIntelligenceProvider } from "../providers/LanguageIntelligenceProvider.js";
import { CLRSCostDecorator } from "../providers/DecoratorProvider.js";
import { CLRSStaticDiagnosticsProvider } from "../providers/StaticDiagnosticsProvider.js";
import { CLRSSymbolNavigationProvider } from "../providers/SymbolNavigationProvider.js";
import { CLRSCallHierarchyProvider } from "../providers/CallHierarchyProvider.js";
import { CLRSSemanticTokensProvider } from "../providers/SemanticTokensProvider.js";
import { CLRSRenameProvider } from "../providers/RenameProvider.js";
import { CLRSDocumentFormattingProvider } from "../providers/FormattingProvider.js";
import { CLRSCodeActionProvider } from "../providers/CodeActionProvider.js";
import { CLRSIncludePathProvider } from "../providers/IncludePathProvider.js";
import { trackDisposable } from "../application/DisposableStore.js";
import { createViewState } from "../providers/ViewState.js";

export function createLanguageCapability(host, { compilationService, analyzeCostUseCase }, options) {
    const { vscode, config, performanceMonitor, developerLogger, presenter } = host;
    const lifecycle = host.createScope();
    // Los archivos incluidos se leen del buffer abierto o del disco.
    const sourceResolver =
        options.sourceResolver ??
        new VSCodeSourceResolver({ vscodeApi: vscode });
    const diagnosticsService =
        options.diagnosticsService ??
        new LanguageDiagnosticsService({
            languageAnalysis: compilationService.languageAnalysis,
            sourceResolver
        });
    const callGraphDiagnosticsService =
        options
            .callGraphDiagnosticsService ??
        new SemanticCallDiagnosticsService();

    const testDiagnosticsService =
        options.testDiagnosticsService ??
        new TestDiagnosticsService();

    requirePort(
        callGraphDiagnosticsService,
        "callGraphDiagnosticsService",
        ["diagnose"]
    );

    const documentAnalysisService =
        options.documentAnalysisService ??
        new DocumentAnalysisService({
            languageDiagnosticsService:
                diagnosticsService,
            analyzeCost:
                (ast, snapshot) =>
                    compilationService
                        .analyzeCostAST(
                            ast,
                            snapshot.semanticModel
                        ),
            maximumSnapshots:
                config
                    .maximumAnalysisSnapshots,
            performanceMonitor
        });

    requirePort(
        documentAnalysisService,
        "documentAnalysisService",
        [
            "analyzeDocument",
            "invalidateDocument",
            "dispose"
        ]
    );

    lifecycle.add(
        documentAnalysisService
    );

    if (typeof documentAnalysisService.onDidChangeDependencies === "function") {
        lifecycle.add(
            new IncludeDependencyMonitor({
                vscodeApi: vscode,
                documentAnalysisService
            }).start()
        );
    }

    const viewState =
        options.viewState ??
        createViewState(
            config.initialShowCost
        );
    const clrsDocumentResolver =
        options.clrsDocumentResolver ??
        new VSCodeClrsDocumentResolver(
            vscode,
            config.languageId
        );

    lifecycle.add(clrsDocumentResolver);

    const codeLensProvider =
        options.codeLensProvider ??
        new CLRSCodeLensProvider({
            analyzeCostUseCase,
            documentAnalysisService,
            vscodeApi: vscode,
            viewState,
            languageId:
                config.languageId
        });

    lifecycle.add(codeLensProvider);

    const costDecorator =
        options.costDecorator ??
        new CLRSCostDecorator({
            analyzeCostUseCase,
            documentAnalysisService,
            vscodeApi: vscode,
            viewState,
            languageId:
                config.languageId
        });

    lifecycle.add(costDecorator);

    const staticDiagnosticsProvider =
        options
            .staticDiagnosticsProvider ??
        new CLRSStaticDiagnosticsProvider({
            vscodeApi: vscode,
            diagnosticsService,
            documentAnalysisService,
            derivedDiagnosticsServices:
                [callGraphDiagnosticsService, testDiagnosticsService],
            languageId:
                config.languageId,
            debounceMs:
                config
                    .diagnosticsDebounceMs,
            developerLogger:
                options.developerLogger ??
                console
        });

    requirePort(
        staticDiagnosticsProvider,
        "staticDiagnosticsProvider",
        [
            "start",
            "refresh",
            "dispose"
        ]
    );

    lifecycle.add(
        staticDiagnosticsProvider
    );
    staticDiagnosticsProvider.start();

    const symbolNavigationProvider =
        options
            .symbolNavigationProvider ??
        new CLRSSymbolNavigationProvider({
            vscodeApi: vscode,
            documentAnalysisService,
            languageId:
                config.languageId,
            developerLogger:
                options.developerLogger ??
                console
        });

    requirePort(
        symbolNavigationProvider,
        "symbolNavigationProvider",
        [
            "provideDocumentSymbols",
            "provideDefinition",
            "provideReferences",
            "dispose"
        ]
    );

    lifecycle.add(
        symbolNavigationProvider
    );

    const callHierarchyProvider =
        options.callHierarchyProvider ??
        new CLRSCallHierarchyProvider({
            vscodeApi: vscode,
            documentAnalysisService,
            languageId:
                config.languageId,
            developerLogger:
                options.developerLogger ??
                console
        });

    requirePort(
        callHierarchyProvider,
        "callHierarchyProvider",
        [
            "prepareCallHierarchy",
            "provideCallHierarchyIncomingCalls",
            "provideCallHierarchyOutgoingCalls",
            "dispose"
        ]
    );

    lifecycle.add(
        callHierarchyProvider
    );

    const languageIntelligenceService =
        options
            .languageIntelligenceService ??
        new LanguageIntelligenceService({ sourceResolver });

    requirePort(
        languageIntelligenceService,
        "languageIntelligenceService",
        [
            "getCompletions",
            "getHover",
            "getSignatureHelp",
            "getInlayHints"
        ]
    );

    const languageIntelligenceProvider =
        options
            .languageIntelligenceProvider ??
        new CLRSLanguageIntelligenceProvider({
            vscodeApi: vscode,
            documentAnalysisService,
            intelligenceService:
                languageIntelligenceService,
            viewState,
            languageId:
                config.languageId,
            developerLogger:
                options.developerLogger ??
                console
        });

    requirePort(
        languageIntelligenceProvider,
        "languageIntelligenceProvider",
        [
            "provideCompletionItems",
            "provideHover",
            "provideSignatureHelp",
            "provideInlayHints",
            "refreshInlayHints",
            "dispose"
        ]
    );

    lifecycle.add(
        languageIntelligenceProvider
    );
    // Los nombres de los parámetros pueden venir de un archivo incluido que cambió.
    if (typeof documentAnalysisService.onDidInvalidate === "function") {
        lifecycle.add(documentAnalysisService.onDidInvalidate(
            () => languageIntelligenceProvider.refreshInlayHints()
        ));
    }

    const semanticTokenService =
        options.semanticTokenService ??
        new SemanticTokenService({ sourceResolver });

    requirePort(
        semanticTokenService,
        "semanticTokenService",
        ["getDocumentTokens"]
    );

    const semanticTokensProvider =
        options.semanticTokensProvider ??
        new CLRSSemanticTokensProvider({
            vscodeApi: vscode,
            documentAnalysisService,
            semanticTokenService,
            languageId:
                config.languageId,
            developerLogger:
                options.developerLogger ??
                console
        });

    requirePort(
        semanticTokensProvider,
        "semanticTokensProvider",
        [
            "provideDocumentSemanticTokens",
            "dispose"
        ]
    );

    lifecycle.add(
        semanticTokensProvider
    );

    const renameService =
        options.renameService ??
        new RenameService();

    requirePort(
        renameService,
        "renameService",
        [
            "prepareRename",
            "planRename"
        ]
    );

    const renameProvider =
        options.renameProvider ??
        new CLRSRenameProvider({
            vscodeApi: vscode,
            documentAnalysisService,
            renameService,
            languageId:
                config.languageId,
            developerLogger:
                options.developerLogger ??
                console
        });

    requirePort(
        renameProvider,
        "renameProvider",
        [
            "prepareRename",
            "provideRenameEdits",
            "dispose"
        ]
    );

    lifecycle.add(renameProvider);

    const formatter =
        options.formatter ??
        new CLRSFormatter();

    requirePort(
        formatter,
        "formatter",
        ["format"]
    );

    const formattingProvider =
        options.formattingProvider ??
        new CLRSDocumentFormattingProvider({
            vscodeApi: vscode,
            documentAnalysisService,
            formatter,
            languageId:
                config.languageId,
            developerLogger:
                options.developerLogger ??
                console
        });

    requirePort(
        formattingProvider,
        "formattingProvider",
        [
            "provideDocumentFormattingEdits",
            "dispose"
        ]
    );

    lifecycle.add(formattingProvider);

    const correctionPlanner =
        options.correctionPlanner ??
        new CLRSCorrectionPlanner();

    requirePort(
        correctionPlanner,
        "correctionPlanner",
        ["planInequivocalCorrections"]
    );

    const correctionExplanationPlanner =
        options
            .correctionExplanationPlanner ??
        new CLRSCorrectionExplanationPlanner();

    requirePort(
        correctionExplanationPlanner,
        "correctionExplanationPlanner",
        ["planExplanatoryCorrections"]
    );

    const codeActionProvider =
        options.codeActionProvider ??
        new CLRSCodeActionProvider({
            vscodeApi: vscode,
            documentAnalysisService,
            correctionPlanner,
            explanationPlanner:
                correctionExplanationPlanner,
            languageId:
                config.languageId,
            developerLogger
        });

    requirePort(
        codeActionProvider,
        "codeActionProvider",
        [
            "provideCodeActions",
            "presentExplanation",
            "dispose"
        ]
    );

    lifecycle.add(codeActionProvider);

    const navigationRegistration =
        registerLanguageNavigation({
            vscodeApi: vscode,
            provider:
                symbolNavigationProvider,
            callHierarchyProvider,
            lifecycle,
            languageId:
                config.languageId
        });
    // Enlace y autocompletado de las rutas de `incluir`.
    const includePathProvider =
        options.includePathProvider ??
        new CLRSIncludePathProvider({
            vscodeApi: vscode,
            sourceResolver,
            languageId: config.languageId,
            developerLogger: options.developerLogger ?? console
        });

    lifecycle.add(includePathProvider);

    const includeSelector = { language: config.languageId };

    if (typeof vscode.languages.registerDocumentLinkProvider === "function") {
        trackDisposable(lifecycle, vscode.languages.registerDocumentLinkProvider(includeSelector, includePathProvider));
    }

    if (typeof vscode.languages.registerCompletionItemProvider === "function") {
        trackDisposable(lifecycle, vscode.languages.registerCompletionItemProvider(
            includeSelector,
            { provideCompletionItems: (document, position) => includePathProvider.provideCompletionItems(document, position) },
            "\"",
            "/"
        ));
    }

    const intelligenceRegistration =
        registerLanguageIntelligence({
            vscodeApi: vscode,
            provider:
                languageIntelligenceProvider,
            viewState,
            presenter,
            lifecycle,
            languageId:
                config.languageId
        });
    const semanticTokensRegistration =
        registerSemanticTokens({
            vscodeApi: vscode,
            provider:
                semanticTokensProvider,
            lifecycle,
            languageId:
                config.languageId
        });
    const refactoringRegistration =
        registerLanguageRefactoring({
            vscodeApi: vscode,
            provider: renameProvider,
            lifecycle,
            languageId:
                config.languageId
        });
    const formattingRegistration =
        registerLanguageFormatting({
            vscodeApi: vscode,
            provider:
                formattingProvider,
            lifecycle,
            languageId:
                config.languageId
        });
    const correctionsRegistration =
        registerLanguageCorrections({
            vscodeApi: vscode,
            provider:
                codeActionProvider,
            lifecycle,
            languageId:
                config.languageId
        });

    return {
        documentAnalysisService,
        clrsDocumentResolver,
        viewState,
        costPresentation: { viewState, codeLensProvider, costDecorator },
        services: {
            diagnosticsService, callGraphDiagnosticsService, testDiagnosticsService, documentAnalysisService,
            languageIntelligenceService, semanticTokenService, renameService, formatter,
            correctionPlanner, correctionExplanationPlanner
        },
        providers: {
            codeLens: codeLensProvider, costDecorator, staticDiagnostics: staticDiagnosticsProvider,
            symbolNavigation: symbolNavigationProvider, callHierarchy: callHierarchyProvider,
            intelligence: languageIntelligenceProvider, semanticTokens: semanticTokensProvider,
            rename: renameProvider, formatting: formattingProvider, codeActions: codeActionProvider
        },
        registrations: {
            navigation: navigationRegistration, intelligence: intelligenceRegistration,
            semanticTokens: semanticTokensRegistration, refactoring: refactoringRegistration,
            formatting: formattingRegistration, corrections: correctionsRegistration
        }
    };
}
