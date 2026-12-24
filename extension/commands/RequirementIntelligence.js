import { trackDisposable } from "../application/DisposableStore.js";
import { REQUIREMENT_TRIGGER_CHARACTERS } from "../providers/RequirementIntelligenceProvider.js";

/** Registra la ayuda de los comentarios de requisitos. */
export function registerRequirementIntelligence({ vscodeApi: { languages }, provider, lifecycle, languageId }) {
    const selector = { language: languageId };

    return Object.freeze({
        completion: trackDisposable(lifecycle,
            languages.registerCompletionItemProvider(selector, provider, ...REQUIREMENT_TRIGGER_CHARACTERS)),
        hover: trackDisposable(lifecycle, languages.registerHoverProvider(selector, provider)),
        definition: trackDisposable(lifecycle, languages.registerDefinitionProvider(selector, provider)),
        references: trackDisposable(lifecycle, languages.registerReferenceProvider(selector, provider))
    });
}
