import { VSCodeSdkHost } from "../adapters/VSCodeSdkHost.js";
import { InstalledSdk } from "../sdk/InstalledSdk.js";
import { SdkLocator } from "../sdk/SdkLocator.js";

/** CLRS SDK, instalado aparte: dónde está y qué decir si no se puede usar. Lo comparten las capacidades que lo necesitan. */
export function createSdk({ vscode, context, config, developerLogger }) {
    const host = new VSCodeSdkHost(vscode, {
        downloadUrl: config.sdkDownloadUrl, terminalEnvironment: context.terminalEnvironment, logger: developerLogger
    });

    return new InstalledSdk(new SdkLocator({ readFolder: () => host.readFolder() }), host);
}
