import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";

export function registerDiagramCommands(
    context,
    options = {}
) {
    const vscode =
        requireObject(
            options.vscodeApi,
            "vscodeApi"
        );
    const controller =
        requirePort(
            options.controller,
            "diagramCommandController",
            ["toggleDiagram", "exportSvg"]
        );
    const lifecycle =
        requirePort(
            options.lifecycle,
            "extensionLifecycle",
            ["add"]
        );

    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.toggleDiagram",
            () =>
                controller
                    .toggleDiagram(context)
        )
    );
    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.exportSVG",
            () =>
                controller.exportSvg()
        )
    );

    return {
        controller
    };
}
