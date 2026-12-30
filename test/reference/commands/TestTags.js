import { trackDisposable } from "../../../extension/application/DisposableStore.js";
import { TEST_TAG_TRIGGER_CHARACTERS } from "../providers/TestTagProvider.js";

/** Registra la ayuda de las etiquetas de las pruebas. */
export function registerTestTags({ vscodeApi: { languages }, provider, lifecycle, languageId }) {
    const selector = { language: languageId };

    trackDisposable(lifecycle, languages.registerCompletionItemProvider(selector, provider, ...TEST_TAG_TRIGGER_CHARACTERS));
    trackDisposable(lifecycle, languages.registerHoverProvider(selector, provider));
}
