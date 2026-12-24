/** Registra el comando que abre la especificación de requisitos. */
export function registerRequirementCommands({ context, vscodeApi, controller, lifecycle }) {
    lifecycle.add(vscodeApi.commands.registerCommand("CLRS.showRequirements", () => controller.open(context)));

    return { controller };
}
