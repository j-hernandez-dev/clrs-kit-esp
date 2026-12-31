import { registerGettingStartedCommands } from "../commands/GettingStartedCommands.js";
import { registerContextualStartCommands } from "../commands/ContextualStartCommands.js";
import { registerCopilotCommands } from "../commands/CopilotCommands.js";

export function createOnboardingCapability(host, { sdk, clrsDocumentResolver }) {
    const { vscode, context, config: { languageId }, capabilities } = host;
    const lifecycle = host.createScope();
    const shared = { vscodeApi: vscode, lifecycle, languageId, documentResolver: clrsDocumentResolver };

    return {
        gettingStarted: registerGettingStartedCommands({ ...shared, capabilities }),
        contextualStart: registerContextualStartCommands({ ...shared, sdk }),
        copilot: registerCopilotCommands({ vscodeApi: vscode, lifecycle, capabilities, extensionPath: context.extensionPath })
    };
}
