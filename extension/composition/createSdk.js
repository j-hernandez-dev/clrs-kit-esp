import { VSCodeSdkHost } from "../adapters/VSCodeSdkHost.js";
import { registerSdkCommands } from "../commands/SdkCommands.js";
import { InstalledSdk } from "../sdk/InstalledSdk.js";
import { SdkLocator } from "../sdk/SdkLocator.js";

/** CLRS SDK, instalado aparte: dónde está y qué hacer si no se puede usar. Lo comparten las capacidades que lo necesitan. */
export function createSdk({ vscode, context, config, developerLogger, createScope }) {
    const lifecycle = createScope();
    const host = new VSCodeSdkHost(vscode, {
        languageId: config.languageId, downloadUrl: config.sdkDownloadUrl,
        terminalEnvironment: context.terminalEnvironment, logger: developerLogger
    });
    const sdk = new InstalledSdk(new SdkLocator({ readFolder: () => host.readFolder() }), host);

    lifecycle.add(host, sdk);
    registerSdkCommands({ vscodeApi: vscode, sdk, host, lifecycle });

    return sdk;
}
