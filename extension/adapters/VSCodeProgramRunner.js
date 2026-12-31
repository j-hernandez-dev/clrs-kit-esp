import path from "node:path";

import { sourcePathKey } from "../../src/api/host/language.js";
import { SdkProgramRun } from "../sdk/SdkProgramRun.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

// Lo que se deja una terminal antes de cerrarla, para que el programa termine.
const FAREWELL_MS = 1000;
/** Lo usa el inicio guiado, para marcar su paso. */
const RAN_CONTEXT = "clrs.hasRunProgram";

/** Ejecuta programas con CLRS SDK en la terminal de VS Code. Sólo hay uno a la vez. */
export class VSCodeProgramRunner {
    #vscode;
    #capabilities;
    #terminalName;
    #traceService;
    #onProblem;
    #createRun;
    #defer;
    #subscription;
    #current = null;
    // Sigue abierta al terminar, para leer lo que escribió el programa. La siguiente la sustituye.
    #terminal = null;

    /**
     * @param {{
     *   capabilities: any, terminalName: string, traceService: any, onProblem: (message: string) => void,
     *   createRun?: (options: any) => SdkProgramRun, setTimeout?: (run: () => void, delay: number) => any
     * }} options
     */
    constructor(vscodeApi, {
        capabilities, terminalName, traceService, onProblem,
        createRun = options => new SdkProgramRun(options), setTimeout: defer = setTimeout
    }) {
        this.#vscode = vscodeApi;
        this.#capabilities = capabilities;
        this.#terminalName = terminalName;
        this.#traceService = traceService;
        this.#onProblem = onProblem;
        this.#createRun = createRun;
        this.#defer = defer;
        // Si se cierra la terminal, el programa termina y lo dice él. Si no llegó a empezar, hay que pedirlo.
        this.#subscription = vscodeApi.window.onDidCloseTerminal?.(terminal => {
            if (this.#terminal !== terminal) { return; }
            this.#terminal = null;
            this.#current?.run.stop();
        });
    }

    /**
     * @param {import("../sdk/SdkLocator.js").Sdk} sdk
     * @param {{ filePath: string, version: number, uri?: any }} document
     */
    async run(sdk, { filePath, version, uri }) {
        this.#capabilities.require(WorkspaceCapability.RUN_PROGRAM);
        this.#leave();

        const folder = this.#vscode.workspace.getWorkspaceFolder(uri ?? this.#vscode.Uri.file(filePath))?.uri.fsPath ??
            path.dirname(filePath);
        const traceId = this.#traceService.start({ sourcePath: filePath, documentVersion: version });
        const current = {
            traceId, filePath, isOpen: false,
            run: this.#createRun({
                sdk, folder,
                program: filePath,
                openTerminal: order => this.#openTerminal(current, folder, order),
                onEvent: event => this.#traceService.accept(traceId, event),
                onEnd: (status, problem) => this.#finish(current, status, problem)
            })
        };

        this.#current = current;
        await current.run.start();
        current.isOpen = true;
        void this.#vscode.commands.executeCommand("setContext", RAN_CONTEXT, true);
    }

    /** Detiene el programa de ese archivo, o el que haya. Dice si había alguno. */
    stop(filePath = null) {
        if (this.#current == null ||
            filePath != null && sourcePathKey(filePath) !== sourcePathKey(this.#current.filePath)) {
            return false;
        }
        this.#leave();

        return true;
    }

    dispose() {
        this.#current?.run.dispose();
        this.#current = null;
        this.#terminal?.dispose();
        this.#terminal = null;
        this.#subscription?.dispose();
    }

    /** El programa en marcha termina, y su terminal se cierra. */
    #leave() {
        const [current, terminal] = [this.#current, this.#terminal];

        this.#current = null;
        this.#terminal = null;
        if (current == null) {
            terminal?.dispose();
            return;
        }

        this.#traceService.accept(current.traceId, { type: "end", status: "cancelled" });
        current.run.stop();
        this.#defer(() => {
            current.run.dispose();
            terminal?.dispose();
        }, FAREWELL_MS);
    }

    #openTerminal(current, folder, order) {
        if (this.#current !== current) { throw new Error("El programa ya no se va a ejecutar."); }
        // La terminal la lee como texto: nada de esto puede necesitar comillas.
        if (!order.every(part => /^[\w:.-]+$/u.test(part))) { throw new Error("CLRS SDK pidió algo que no se puede escribir en la terminal."); }

        const terminal = this.#vscode.window.createTerminal({ name: this.#terminalName, cwd: folder, isTransient: true });

        this.#terminal = terminal;
        terminal.show();
        terminal.sendText(["clrs", ...order].join(" "));
    }

    #finish(current, status, problem) {
        if (this.#current !== current) { return; }

        this.#current = null;
        this.#traceService.accept(current.traceId, { type: "end", status });
        // Si no llegó a abrirse la terminal, lo dice `run`.
        if (problem != null && current.isOpen) { this.#onProblem(problem); }
    }
}
