import { SdkProblem } from "../sdk/SdkLocator.js";

export const SDK_FOLDER_SETTING = "clrs.sdk.carpeta";

const DOWNLOAD = "Descargar CLRS SDK";
const CHOOSE_FOLDER = "Indicar su carpeta";

/** Lo que CLRS SDK necesita de VS Code: su ajuste, sus avisos y las terminales. */
export class VSCodeSdkHost {
    #vscode;
    #downloadUrl;
    #terminalEnvironment;
    #logger;

    /** @param {{ downloadUrl: string, terminalEnvironment?: any, logger?: any }} options */
    constructor(vscodeApi, { downloadUrl, terminalEnvironment = null, logger = console }) {
        this.#vscode = vscodeApi;
        this.#downloadUrl = downloadUrl;
        this.#terminalEnvironment = terminalEnvironment;
        this.#logger = logger;
    }

    /** La carpeta que eligió la persona. El ajuste es del equipo: un proyecto no puede cambiarlo. */
    readFolder() {
        return String(this.#vscode.workspace.getConfiguration().get(SDK_FOLDER_SETTING) ?? "").trim();
    }

    /** Explica por qué no se puede usar el SDK y ofrece cómo arreglarlo. No espera a que se elija nada. */
    explain(error) {
        const buttons = error.code === SdkProblem.NEW ? [CHOOSE_FOLDER] : [DOWNLOAD, CHOOSE_FOLDER];

        void this.#ask(error.publicMessage, buttons).catch(failure => {
            this.#logger.error?.("Error attending the CLRS SDK notice:", failure);
        });
    }

    async #ask(message, buttons) {
        switch (await this.#vscode.window.showErrorMessage(message, ...buttons)) {
            case DOWNLOAD:
                await this.#vscode.env.openExternal(this.#vscode.Uri.parse(this.#downloadUrl));
                break;
            case CHOOSE_FOLDER:
                await this.#vscode.commands.executeCommand("workbench.action.openSettings", SDK_FOLDER_SETTING);
        }
    }

    /** Pone `clrs` en las terminales que se abran desde ahora, aunque se instalara con VS Code abierto. */
    addToTerminals({ folder }) {
        const environment = this.#terminalEnvironment;
        const value = folder + (process.platform === "win32" ? ";" : ":");

        // Repetirlo haría que VS Code pidiera reiniciar las terminales abiertas.
        if (environment == null || environment.get("PATH")?.value === value) { return; }

        environment.persistent = false;
        environment.description = "Añade la orden `clrs`.";
        environment.prepend("PATH", value, { applyAtProcessCreation: true, applyAtShellIntegration: true });
    }
}
