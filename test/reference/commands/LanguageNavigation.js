import {
    requireObject,
    requirePort
} from "../../../src/api/shared/application.js";
import { trackDisposable } from "../../../extension/application/DisposableStore.js";

/**
 * Registra las capacidades nativas de símbolos y navegación del lenguaje.
 */
export function registerLanguageNavigation(
    options = {}
) {
    const vscode =
        requireObject(
            options.vscodeApi,
            "vscodeApi"
        );
    const provider =
        requirePort(
            options.provider,
            "symbolNavigationProvider",
            [
                "provideDocumentSymbols",
                "provideDefinition",
                "provideReferences"
            ]
        );
    const callHierarchyProvider =
        requirePort(
            options.callHierarchyProvider,
            "callHierarchyProvider",
            [
                "prepareCallHierarchy",
                "provideCallHierarchyIncomingCalls",
                "provideCallHierarchyOutgoingCalls"
            ]
        );
    const lifecycle =
        requirePort(
            options.lifecycle,
            "extensionLifecycle",
            ["add"]
        );
    const selector = {
        language: options.languageId
    };
    return Object.freeze({
        documentSymbols: trackDisposable(lifecycle, vscode.languages.registerDocumentSymbolProvider(selector, provider)),
        definition: trackDisposable(lifecycle, vscode.languages.registerDefinitionProvider(selector, provider)),
        references: trackDisposable(lifecycle, vscode.languages.registerReferenceProvider(selector, provider)),
        callHierarchy: trackDisposable(lifecycle, vscode.languages.registerCallHierarchyProvider(selector, callHierarchyProvider))
    });
}
