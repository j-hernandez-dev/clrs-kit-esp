import { applicationSuccess } from "../../src/api/shared/application.js";
import { trackDisposable } from "../application/DisposableStore.js";

/** La orden con la que `clrs lsp` pide enseñar una explicación. No está en la paleta. */
export const EXPLAIN_CORRECTION_COMMAND = "CLRS.explainCorrection";

/** Las órdenes que acompañan a las ayudas del editor. */
export function registerLanguageCommands({ vscodeApi: { commands, window }, sdk, features, viewState, presenter, lifecycle }) {
    const register = (name, run) => trackDisposable(lifecycle, commands.registerCommand(name, run));

    register("CLRS.toggleInlayHints", () => {
        viewState.showInlayHints = !viewState.showInlayHints;
        features.refreshInlayHints();
        presenter.info(viewState.showInlayHints
            ? "Mostrando indicaciones (Inlay Hints)."
            : "Ocultando indicaciones (Inlay Hints).");

        return applicationSuccess({ showInlayHints: viewState.showInlayHints });
    });
    register("CLRS.formatDocument", async () => {
        // Sin el SDK, VS Code diría que falta una extensión para dar formato.
        try {
            await sdk.find();
        } catch (error) {
            sdk.explain(error);
            return;
        }
        await commands.executeCommand("editor.action.formatDocument");
    });
    register(EXPLAIN_CORRECTION_COMMAND, async explanation => {
        if (!isExplanation(explanation)) { return false; }

        await window.showInformationMessage(explanation.title, {
            modal: true,
            detail: [
                explanation.summary,
                "",
                "Qué puedes revisar:",
                ...explanation.guidance.map((item, index) => `${index + 1}. ${item}`)
            ].join("\n")
        });

        return true;
    });
}

/** Cualquiera puede ejecutar la orden, con lo que sea. */
function isExplanation(value) {
    return typeof value?.title === "string" && value.title.length > 0 &&
        typeof value.summary === "string" &&
        Array.isArray(value.guidance) &&
        value.guidance.every(item => typeof item === "string" && item.length > 0);
}
