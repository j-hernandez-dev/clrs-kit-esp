import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";
import { trackDisposable } from "../application/DisposableStore.js";

/**
 * Registra las capacidades de asistencia interactiva del lenguaje.
 */
export function registerLanguageIntelligence(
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
            "languageIntelligenceProvider",
            [
                "provideCompletionItems",
                "provideHover",
                "provideSignatureHelp",
                "provideInlayHints"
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
        completion: trackDisposable(lifecycle, vscode.languages.registerCompletionItemProvider(selector, provider)),
        hover: trackDisposable(lifecycle, vscode.languages.registerHoverProvider(selector, provider)),
        signatureHelp: trackDisposable(lifecycle, vscode.languages.registerSignatureHelpProvider(selector, provider, "(", ",")),
        inlayHints: trackDisposable(lifecycle, vscode.languages.registerInlayHintsProvider(selector, provider))
    });
}
