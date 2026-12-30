/** Quien depura es `clrs dap`: VS Code habla con él, y abre la terminal que le pide para el programa. */
export class CLRSDebugAdapterFactory {
    #vscode;
    #sdk;

    /** @param {{ vscodeApi: any, sdk: import("../sdk/InstalledSdk.js").InstalledSdk }} options */
    constructor({ vscodeApi, sdk }) {
        this.#vscode = vscodeApi;
        this.#sdk = sdk;
    }

    async createDebugAdapterDescriptor() {
        const { command, folder } = await this.#sdk.find();

        return new this.#vscode.DebugAdapterExecutable(command, ["dap"], { cwd: folder });
    }
}
