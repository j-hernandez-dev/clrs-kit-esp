import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { targetUri } from "./CommandTarget.js";

/** Registra el comando que abre el diagrama. */
export function registerDiagramCommands(context, options = {}) {
    const { commands } = requireObject(options.vscodeApi, "vscodeApi");
    const controller = requirePort(options.controller, "diagramCommandController", ["toggleDiagram"]);
    const lifecycle = requirePort(options.lifecycle, "extensionLifecycle", ["add"]);
    const sdk = requirePort(options.sdk, "sdk", ["explainIfMissing"]);

    lifecycle.add(commands.registerCommand("CLRS.toggleDiagram", target => {
        void sdk.explainIfMissing();

        return controller.toggleDiagram(context, targetUri(target));
    }));

    return { controller };
}
