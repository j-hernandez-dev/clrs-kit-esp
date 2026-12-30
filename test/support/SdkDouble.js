/** Un CLRS SDK instalado, sin ningún programa detrás. */
export const INSTALLED_SDK = Object.freeze({ command: "/sdk/bin/clrs", folder: "/sdk/bin", version: "4.0.0" });

/**
 * Lo que necesita `CodeCommandController` para ejecutar.
 *
 * @param {{ run?: (sdk: any, document: any) => any, stop?: (filePath: string|null) => boolean, find?: () => any, explain?: (error: any) => void }} [own]
 */
export function createSdkDouble({ run = () => {}, stop = () => false, find = () => INSTALLED_SDK, explain = () => {} } = {}) {
    return {
        sdk: { find: async () => find(), explain, explainIfMissing: async () => {} },
        runner: { run: async (sdk, document) => run(sdk, document), stop }
    };
}
