import { registerGettingStartedCommands } from "../commands/GettingStartedCommands.js";
import { registerContextualStartCommands } from "../commands/ContextualStartCommands.js";
import { registerCopilotCommands } from "../commands/CopilotCommands.js";

export function createOnboardingCapability(host) {
    const { vscode, context, config, capabilities } = host;
    const lifecycle = host.createScope();
    const gettingStartedRegistration =
        registerGettingStartedCommands({
            vscodeApi: vscode,
            lifecycle,
            capabilities,
            languageId:
                config.languageId
        });
    const contextualStartRegistration =
        registerContextualStartCommands({
            vscodeApi: vscode,
            lifecycle,
            languageId:
                config.languageId
        });
    const copilotRegistration =
        registerCopilotCommands({
            vscodeApi: vscode,
            lifecycle,
            capabilities,
            extensionPath:
                context.extensionPath
        });

    return {
        gettingStarted: gettingStartedRegistration,
        contextualStart: contextualStartRegistration,
        copilot: copilotRegistration
    };
}
