import { ApplicationError } from "../../src/api/shared/application.js";
import { DebugConnection } from "./DebugConnection.js";
import { describeEarlyEnd } from "./SdkProcess.js";
import { SdkTrace } from "./SdkTrace.js";

/**
 * Un programa que ejecuta CLRS SDK en una terminal del editor, sin depurarlo.
 *
 * Se pide a `clrs dap` porque así cuenta por dónde pasa el programa y cómo termina
 * cada prueba, mientras la terminal muestra lo mismo que `clrs programa.clrs`.
 */
export class SdkProgramRun {
    #connection = null;
    #status = null;
    #hasEnded = false;
    #isStopping = false;
    // Quien espera a que se abra la terminal.
    #opening = Promise.withResolvers();

    /**
     * @param {{
     *   sdk: import("./SdkLocator.js").Sdk, program: string, folder: string,
     *   openTerminal: (args: string[]) => void, onEvent: (event: any) => void,
     *   onEnd: (status: "correct"|"error"|"cancelled", problem: string|null) => void,
     *   connect?: (command: string, options: any) => DebugConnection
     * }} options
     *   `folder` es de donde parten los archivos que usa el programa. `openTerminal` recibe lo que
     *   hay que pedirle a `clrs` en ella y `onEvent`, los avisos de la ejecución. `problem` explica
     *   por qué no se pudo ejecutar: lo que falla dentro del programa ya lo dice la terminal.
     */
    constructor({ sdk, program, folder, openTerminal, onEvent, onEnd, connect = (command, options) => new DebugConnection(command, options) }) {
        this.sdk = sdk;
        this.program = program;
        this.folder = folder;
        this.openTerminal = openTerminal;
        this.onEnd = onEnd;
        this.connect = connect;
        this.trace = new SdkTrace(onEvent);
    }

    /** Espera a que la terminal esté abierta. Falla si no se pudo. */
    start() {
        this.#connection = this.connect(this.sdk.command, {
            folder: this.folder,
            onEvent: (event, body) => this.#hear(event, body),
            onRequest: (command, args) => {
                if (command !== "runInTerminal") { throw new Error(`CLRS Kit Español no puede hacer «${command}».`); }

                // Lo primero es la ruta del propio `clrs`.
                this.openTerminal(args.args.slice(1));
                this.#opening.resolve();
            },
            onClose: reason => this.#end("error", describeEarlyEnd(reason))
        });
        this.#converse().catch(error => this.#end("error", error.publicMessage ?? error.message));

        return this.#opening.promise;
    }

    /** Pide que termine. Avisará como siempre, con lo último que ocurrió. */
    stop() {
        if (this.#hasEnded || this.#isStopping) { return; }

        this.#isStopping = true;
        // Si no contesta, es que ya terminó.
        this.#connection?.request("terminate").catch(() => {});
    }

    dispose() {
        this.#hasEnded = true;
        // Nadie se queda esperando una terminal que ya no se va a abrir.
        this.#opening.resolve();
        this.#connection?.dispose();
    }

    async #converse() {
        await this.#connection.request("initialize", { adapterID: "clrs", clientID: "clrs-kit", supportsRunInTerminalRequest: true });
        await this.#connection.request("launch", {
            program: this.program, cwd: this.folder, noDebug: true, stopOnEntry: false, reports: ["results", "steps"]
        });
        await this.#connection.request("configurationDone");
    }

    #hear(event, body) {
        switch (event) {
            case "clrs/started":
                this.trace.start(body);
                break;
            case "clrs/steps":
                this.trace.addSteps(body);
                break;
            case "clrs/testFinished":
                this.trace.addTest(body);
                break;
            case "clrs/finished":
                this.#status = body.status;
                break;
            case "terminated":
                // Uno que se detiene a medias no llega a decir cómo terminó. Si no se pudo ejecutar, el
                // motivo llega justo antes, como respuesta a lo que se pidió: se atiende primero.
                setImmediate(() => this.#end(this.#status ?? "cancelled", null));
        }
    }

    #end(status, problem) {
        if (this.#hasEnded) { return; }

        if (this.#isStopping) { [status, problem] = ["cancelled", null]; }
        // Mientras alguien espera la terminal, el problema se le dice a él.
        if (problem != null) { this.#opening.reject(ApplicationError.invalidRequest(problem)); }
        this.dispose();
        this.onEnd(status, problem);
    }
}
