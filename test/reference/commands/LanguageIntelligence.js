import {
    applicationSuccess,
    requireObject,
    requirePort
} from "../../../src/api/shared/application.js";
import { trackDisposable } from "../../../extension/application/DisposableStore.js";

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
                "provideInlayHints",
                "refreshInlayHints"
            ]
        );
    const viewState =
        requireObject(
            options.viewState,
            "viewState"
        );
    const presenter =
        requirePort(
            options.presenter,
            "notificationPresenter",
            ["info"]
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

    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.toggleInlayHints",
            () => {
                viewState.showInlayHints =
                    !viewState.showInlayHints;
                provider.refreshInlayHints();
                presenter.info(
                    viewState.showInlayHints
                        ? "Mostrando indicaciones (Inlay Hints)."
                        : "Ocultando indicaciones (Inlay Hints)."
                );

                return applicationSuccess({
                    showInlayHints:
                        viewState.showInlayHints
                });
            }
        )
    );

    return Object.freeze({
        // Al escribir el punto se ofrecen los campos.
        completion: trackDisposable(lifecycle, vscode.languages.registerCompletionItemProvider(selector, provider, ".")),
        hover: trackDisposable(lifecycle, vscode.languages.registerHoverProvider(selector, provider)),
        signatureHelp: trackDisposable(lifecycle, vscode.languages.registerSignatureHelpProvider(selector, provider, "(", ",")),
        inlayHints: trackDisposable(lifecycle, vscode.languages.registerInlayHintsProvider(selector, provider))
    });
}
