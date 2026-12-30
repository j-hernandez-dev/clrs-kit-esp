import { trackDisposable } from "../../../extension/application/DisposableStore.js";

/** Registra los enlaces y las sugerencias de las rutas de `incluir`. */
export function registerIncludePaths({ vscodeApi: { languages }, provider, lifecycle, languageId }) {
    const selector = { language: languageId };

    return Object.freeze({
        links: trackDisposable(lifecycle, languages.registerDocumentLinkProvider(selector, provider)),
        completion: trackDisposable(lifecycle, languages.registerCompletionItemProvider(selector, provider, "\"", "/"))
    });
}
