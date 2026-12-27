import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";
import { targetUri } from "./CommandTarget.js";

export function registerDebugCommands(
    options = {}
) {
    const vscode = requireObject(
        options.vscodeApi,
        "vscodeApi"
    );
    const controller = requirePort(
        options.controller,
        "debugCommandController",
        ["startDebugging"]
    );
    const lifecycle = requirePort(
        options.lifecycle,
        "extensionLifecycle",
        ["add"]
    );

    lifecycle.add(
        vscode.commands.registerCommand(
            "CLRS.debugCode",
            target => controller.startDebugging(targetUri(target))
        )
    );
    lifecycle.add(
        vscode.debug
            .registerDebugConfigurationProvider(
                options.debugType,
                options.configurationProvider
            )
    );
    lifecycle.add(
        vscode.debug
            .registerDebugAdapterDescriptorFactory(
                options.debugType,
                options.adapterFactory
            )
    );

    return {
        controller,
        configurationProvider:
            options.configurationProvider,
        adapterFactory:
            options.adapterFactory
    };
}
