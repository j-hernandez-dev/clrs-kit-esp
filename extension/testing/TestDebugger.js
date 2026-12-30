import path from "node:path";

import { ApplicationError, requireObject } from "../../src/api/shared/application.js";
import { DisposableStore } from "../application/DisposableStore.js";
import { SdkTestReport, describeTestLaunch } from "./SdkTestRun.js";

/**
 * Depura las pruebas de un archivo. Quien habla con `clrs dap` es VS Code, en una sesión como la de
 * cualquier programa; aquí se recibe además lo que cuenta de cada prueba.
 */
export class TestDebugger {
    #vscode;
    #debugType;
    #nextId = 1;

    constructor({ vscodeApi, debugType }) {
        this.#vscode = requireObject(vscodeApi, "vscodeApi");
        this.#debugType = debugType;
    }

    /**
     * @param {import("./SdkTestRun.js").TestRequest & {
     *   uri: any, run: any, signal: AbortSignal, onStart: (test: any) => void, onResult: (result: any) => void
     * }} request `run` es la ejecución del panel
     * @returns {Promise<import("./SdkTestRun.js").TestOutcome>}
     */
    async debug({ uri, run, signal, onStart, onResult, ...request }) {
        const { debug, workspace } = this.#vscode;
        const id = `clrs-pruebas-${this.#nextId++}`;
        const isOwn = session => session.configuration.__clrsRun === id;
        const report = new SdkTestReport({ program: request.program, onStart, onResult });
        const ending = Promise.withResolvers();
        const subscriptions = new DisposableStore();
        let session = null;
        const stop = () => { if (session != null) { void debug.stopDebugging(session); } };

        subscriptions.add(
            debug.onDidStartDebugSession(started => {
                if (!isOwn(started)) { return; }
                session = started;
                // Se canceló mientras se abría.
                if (signal.aborted) { stop(); }
            }),
            debug.onDidReceiveDebugSessionCustomEvent(event => {
                if (isOwn(event.session)) { report.hear(event.event, event.body); }
            }),
            debug.onDidTerminateDebugSession(ended => { if (isOwn(ended)) { ending.resolve(); } })
        );
        signal.addEventListener("abort", stop, { once: true });

        try {
            const isStarted = await debug.startDebugging(workspace.getWorkspaceFolder(uri), {
                type: this.#debugType,
                request: "launch",
                name: `Pruebas: ${path.basename(uri.fsPath)}`,
                ...describeTestLaunch(request),
                // Un punto de interrupción basta para detenerse. Sin ninguno, se detiene al empezar cada prueba.
                __clrsRun: id
            }, {
                // Así «Reiniciar» repite la prueba, en vez de lanzar esta configuración otra vez.
                testRun: run,
                // Se ejecuta lo que se ve, sin guardar. Si no, VS Code guardaría los archivos abiertos y,
                // con uno sin título, abriría «Guardar como» y no empezaría hasta que se cerrara.
                suppressSaveBeforeStart: true
            });

            if (!isStarted) { throw ApplicationError.invalidRequest("VS Code no pudo iniciar la sesión de depuración."); }
            await ending.promise;

            return report.end({ isCancelled: signal.aborted });
        } finally {
            signal.removeEventListener("abort", stop);
            subscriptions.dispose();
        }
    }
}
