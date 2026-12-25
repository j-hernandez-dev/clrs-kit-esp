import path from "node:path";

import { ApplicationError, requireObject } from "../../src/api/shared/application.js";
import { VSCodeExecutionSessions } from "../adapters/VSCodeExecutionSessions.js";

/**
 * Une una ejecución del panel de pruebas con el depurador de CLRS.
 *
 * El panel abre la sesión de VS Code; su adaptador pide lanzar el programa y,
 * en vez de abrir una terminal, recibe los canales del proceso que ejecuta las
 * pruebas. La misma sesión sirve a todos los casos de un archivo.
 */
export class TestDebugger {
    #sessions;
    // Las sesiones que esperan a que el adaptador las lance.
    #waiting = new Map();
    #nextId = 1;

    constructor({ vscodeApi, traceService, debugType, developerLogger = console }) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.traceService = traceService;
        this.debugType = debugType;
        this.#sessions = new VSCodeExecutionSessions({ executionTraceService: traceService, logger: developerLogger });
    }

    /**
     * @param {{ uri: any, run: any, stop: () => void, signal: AbortSignal }} options
     * `run` es la ejecución del panel y `stop` la detiene si quien depura cierra la sesión.
     */
    create({ uri, run, stop, signal }) {
        return new TestDebugSession({
            uri, run, stop, signal,
            id: `clrs-pruebas-${this.#nextId++}`,
            vscode: this.vscode,
            traceService: this.traceService,
            debugType: this.debugType,
            sessions: this.#sessions,
            waiting: this.#waiting
        });
    }

    /** Lo que pide el adaptador al configurar los puntos de interrupción. */
    launch(configuration, owner) {
        const session = this.#waiting.get(configuration.__clrsTests);

        if (session == null) {
            throw ApplicationError.invalidRequest("Esta sesión de depuración ya no corresponde a ninguna prueba.");
        }
        this.#waiting.delete(configuration.__clrsTests);

        return session.launch(configuration, owner);
    }

    dispose() {
        this.#waiting.clear();
        this.#sessions.dispose();
    }
}

class TestDebugSession {
    #record = null;
    #resolve;
    #reject;

    constructor(options) {
        Object.assign(this, options);
    }

    /** Abre la sesión y espera sus canales. */
    async open() {
        const { debug, workspace } = this.vscode;
        const channels = new Promise((resolve, reject) => {
            this.#resolve = resolve;
            this.#reject = reject;
        });
        const fail = message => this.#reject(ApplicationError.invalidRequest(message));
        // Puede cerrarse antes de lanzar el programa, y nadie más avisaría.
        const subscription = debug.onDidTerminateDebugSession(session => {
            if (session.configuration?.__clrsTests === this.id) { fail("La sesión de depuración se cerró antes de empezar."); }
        });
        const cancel = () => fail("La depuración se canceló.");

        this.signal.addEventListener("abort", cancel, { once: true });
        this.waiting.set(this.id, this);
        // Si la apertura falla, el rechazo ya se trata más abajo.
        channels.catch(() => {});

        try {
            const isStarted = await debug.startDebugging(workspace.getWorkspaceFolder?.(this.uri), {
                type: this.debugType,
                request: "launch",
                name: `Pruebas: ${path.basename(this.uri.fsPath)}`,
                program: this.uri.fsPath,
                __clrsTests: this.id
            }, {
                // Así «Reiniciar» repite la prueba, en vez de lanzar esta configuración otra vez.
                testRun: this.run,
                // Se ejecuta lo que se ve, sin guardar. Si no, VS Code guardaría los archivos abiertos y,
                // con uno sin título, abriría «Guardar como» y no empezaría hasta que se cerrara.
                suppressSaveBeforeStart: true
            });

            if (!isStarted) { fail("VS Code no pudo iniciar la sesión de depuración."); }

            return await channels;
        } finally {
            this.waiting.delete(this.id);
            this.signal.removeEventListener("abort", cancel);
            subscription.dispose();
        }
    }

    launch(configuration, owner) {
        const record = this.sessions.start(this.uri.fsPath, {
            debug: true,
            breakpoints: configuration.__clrsBreakpoints,
            stopOnEntry: configuration.stopOnEntry,
            debugOwner: owner
        });
        const control = record.controlSession;

        this.#record = record;
        this.#resolve({ tracePath: record.files.file("trace.jsonl"), controlPath: record.files.file("control.json") });

        return {
            trace: this.sessions.snapshot(record),
            // El proceso es de esta ejecución: lo detiene ella, y no el propio programa.
            controlSession: Object.freeze({
                setBreakpoints: breakpoints => control.setBreakpoints(breakpoints),
                ...Object.fromEntries(["pause", "continue", "stepIn", "stepOver", "stepOut"].map(name => [name, () => control[name]()])),
                terminate: () => this.stop()
            })
        };
    }

    /** El caso siguiente es otro proceso: no debe repetir la última orden del anterior. */
    endCase() {
        this.#record?.controlSession.write("configure");
    }

    /** Muestra en la consola de depuración lo que escribe la prueba. */
    write(text) {
        this.#accept({ type: "output", category: "stdout", output: `${text}\n` });
    }

    /** @param {"correct"|"error"|"cancelled"} status */
    close(status) {
        if (this.#record == null) { return; }

        // Los últimos avisos del proceso van antes del final.
        this.#record.reader.poll();
        this.#accept({ type: "end", status });
        this.sessions.finish(this.#record);
        this.#record = null;
    }

    #accept(event) {
        if (this.#record != null) { this.traceService.accept(this.#record.traceId, event); }
    }
}
