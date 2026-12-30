import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { targetUri } from "./CommandTarget.js";

/** Registra el comando que abre el informe. Sobre una función del editor recibe cuál es. */
export function registerComplexityReportCommands(context, options = {}) {
    const { commands } = requireObject(options.vscodeApi, "vscodeApi");
    const controller = requirePort(options.controller, "complexityReportController", ["openReport"]);
    const lifecycle = requirePort(options.lifecycle, "extensionLifecycle", ["add"]);
    const sdk = requirePort(options.sdk, "sdk", ["explainIfMissing"]);

    lifecycle.add(commands.registerCommand("CLRS.showComplexityReport", target => {
        void sdk.explainIfMissing();

        return controller.openReport(context, { functionId: target?.functionId ?? null, uri: targetUri(target) });
    }));

    return { controller };
}
