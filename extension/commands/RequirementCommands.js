import { targetUri } from "./CommandTarget.js";

/** Registra el comando que abre la especificación de requisitos. */
export function registerRequirementCommands({ context, vscodeApi, controller, lifecycle }) {
    lifecycle.add(vscodeApi.commands.registerCommand("CLRS.showRequirements", target => controller.open(context, targetUri(target))));

    return { controller };
}
