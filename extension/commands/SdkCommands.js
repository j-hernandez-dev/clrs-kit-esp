/** Lo que se puede hacer para tener CLRS SDK. */
export function registerSdkCommands({ vscodeApi, sdk, host, lifecycle }) {
    const commands = {
        "CLRS.downloadSdk": () => sdk.download(),
        "CLRS.chooseSdkFolder": () => sdk.chooseFolder(),
        "CLRS.installPreviousVersion": () => host.installPreviousVersion()
    };

    for (const [id, run] of Object.entries(commands)) { lifecycle.add(vscodeApi.commands.registerCommand(id, run)); }

    return Object.freeze({ commandIds: Object.freeze(Object.keys(commands)) });
}
