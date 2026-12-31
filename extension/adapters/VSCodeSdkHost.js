import { EXTENSION_ID, SDK_FOLDER_SETTING } from "../config/ExtensionConfiguration.js";
import { PREVIOUS_VERSION, SdkProblem } from "../sdk/SdkLocator.js";
import { describeSdkProblem } from "../sdk/SdkRemedies.js";

/** Lo usa el inicio guiado, para marcar su primer paso. */
const READY_CONTEXT = "clrs.sdkReady";
const RELOAD = "Volver a cargar la ventana";

/** Lo que CLRS SDK necesita de VS Code: su ajuste, sus avisos y las terminales. */
export class VSCodeSdkHost {
    #vscode;
    #languageId;
    #downloadUrl;
    #terminalEnvironment;
    #logger;
    #status = null;

    /** @param {{ languageId: string, downloadUrl: string, terminalEnvironment?: any, logger?: any }} options */
    constructor(vscodeApi, { languageId, downloadUrl, terminalEnvironment = null, logger = console }) {
        this.#vscode = vscodeApi;
        this.#languageId = languageId;
        this.#downloadUrl = downloadUrl;
        this.#terminalEnvironment = terminalEnvironment;
        this.#logger = logger;
    }

    /** La carpeta que eligió la persona. El ajuste es del equipo: un proyecto no puede cambiarlo. */
    readFolder() {
        return String(this.#vscode.workspace.getConfiguration().get(SDK_FOLDER_SETTING) ?? "").trim();
    }

    async saveFolder(folder) {
        await this.#vscode.workspace.getConfiguration().update(SDK_FOLDER_SETTING, folder, true);
    }

    /** @returns {Promise<string|null>} la carpeta que se elige, o null si se cancela */
    async askForFolder() {
        const [folder] = await this.#vscode.window.showOpenDialog({
            canSelectFiles: false, canSelectFolders: true, title: "Carpeta de CLRS SDK", openLabel: "Usar esta carpeta"
        }) ?? [];

        return folder?.fsPath ?? null;
    }

    async openDownload() {
        await this.#vscode.env.openExternal(this.#vscode.Uri.parse(this.#downloadUrl));
    }

    /** Explica por qué no se puede usar el SDK y ofrece cómo arreglarlo. No espera a que se elija nada. */
    explain(error) {
        // Con WSL, SSH o un contenedor, los programas se ejecutan en el otro equipo.
        const isMissingThere = error.code === SdkProblem.NOT_FOUND && this.#vscode.env.remoteName;
        const message = error.publicMessage + (isMissingThere ? " Instálalo en el equipo remoto, que es donde se ejecutan." : "");

        void this.#offer(message, describeSdkProblem(error).remedies);
    }

    async #offer(message, remedies) {
        const chosen = await this.#vscode.window.showErrorMessage(message, ...remedies.map(({ title }) => title));
        const remedy = remedies.find(({ title }) => title === chosen);

        if (remedy == null) { return; }

        try {
            await this.#vscode.commands.executeCommand(remedy.command, ...remedy.arguments ?? []);
        } catch (failure) {
            this.#logger.error?.("Error attending the CLRS SDK notice:", failure);
            void this.#vscode.window.showErrorMessage(`No se pudo completar «${remedy.title}».`);
        }
    }

    /**
     * Deja a la vista si hay un SDK que sirva: en el inicio guiado y, junto al lenguaje del archivo, en la barra de estado.
     *
     * @param {import("../sdk/SdkLocator.js").Sdk|null} sdk
     * @param {any} [error] por qué no lo hay
     */
    show(sdk, error = null) {
        const { commands, languages, LanguageStatusSeverity: Severity } = this.#vscode;

        void commands.executeCommand("setContext", READY_CONTEXT, sdk != null);
        this.#status ??= languages.createLanguageStatusItem("clrs.sdk", { language: this.#languageId });
        this.#status.name = "CLRS SDK";
        if (sdk != null) {
            Object.assign(this.#status, { text: `CLRS SDK ${sdk.version}`, severity: Severity.Information, command: undefined });
        } else {
            const { summary, remedies: [command] } = describeSdkProblem(error);

            Object.assign(this.#status, { text: summary, severity: Severity.Error, command });
        }
    }

    /** Ya está el que hacía falta. */
    welcome({ version }) {
        void this.#vscode.window.showInformationMessage(`CLRS SDK ${version} está listo. Ya puedes ejecutar tus programas.`);
    }

    /** Vuelve a la última versión que no necesita el SDK. VS Code la deja fija: no la actualiza hasta que se le pida. */
    async installPreviousVersion() {
        const { commands, window } = this.#vscode;

        await commands.executeCommand("workbench.extensions.installExtension", `${EXTENSION_ID}@${PREVIOUS_VERSION}`);

        if (await window.showInformationMessage(`CLRS Kit ${PREVIOUS_VERSION} está instalado. Falta volver a cargar la ventana.`, RELOAD) === RELOAD) {
            await commands.executeCommand("workbench.action.reloadWindow");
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

    dispose() {
        this.#status?.dispose();
    }
}
