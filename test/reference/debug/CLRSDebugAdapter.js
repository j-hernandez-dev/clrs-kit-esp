import path from "node:path";
import { WORKSPACE_TRUST_REQUIRED } from "../../../extension/security/WorkspaceCapabilities.js";
import { BreakpointExpressionCompiler } from "./BreakpointExpressionCompiler.js";
import { CLRSBreakpoints } from "./CLRSBreakpoints.js";
import { CLRSDebugExecutionSession } from "./CLRSDebugExecutionSession.js";
import { CLRSDebugSources } from "./CLRSDebugSources.js";
import { CLRSDebugStateStore } from "./CLRSDebugStateStore.js";

const THREAD_ID = 1;
const CAPABILITIES = Object.freeze({
    supportsConfigurationDoneRequest: true,
    supportsTerminateRequest: true,
    supportTerminateDebuggee: true,
    supportsRestartRequest: false,
    supportsStepBack: false,
    supportsSetVariable: false,
    supportsEvaluateForHovers: false,
    supportsConditionalBreakpoints: true,
    supportsHitConditionalBreakpoints: true,
    supportsLogPoints: true
});
// Las órdenes de avanzar, con el nombre que les da el control del programa.
const RESUME = Object.freeze({ continue: "continue", next: "stepOver", stepIn: "stepIn", stepOut: "stepOut" });

/** Atiende a VS Code con el protocolo DAP: una instancia por cada lanzamiento. */
export class CLRSDebugAdapter {
    #sequence = 1;
    #sources = null;

    constructor(options) {
        this.messageEmitter = options.messageEmitter;
        this.onDidSendMessage = this.messageEmitter.event;
        this.execution = new CLRSDebugExecutionSession({
            traceService: options.executionTraceService,
            launch: options.launchProgram,
            onEvent: event => this.handleTraceEvent(event)
        });
        this.logger = options.logger ?? console;
        this.onDispose = options.onDispose ?? (() => {});
        this.createDebugSources = options.createDebugSources ?? (program => new CLRSDebugSources(program));
        this.stateStore = new CLRSDebugStateStore();
        this.breakpoints = new CLRSBreakpoints(new BreakpointExpressionCompiler());
        this.launchConfiguration = null;
        this.stopped = false;
        this.terminated = false;
        this.disposed = false;
    }

    /** La sesión la abrió el panel de pruebas de `clrs.lib.tst`. */
    get isTestRun() {
        return this.launchConfiguration?.__clrsTests != null;
    }

    /** «Ejecutar sin depurar»: el programa corre sin detenerse en ningún sitio. */
    get isDebugging() {
        return this.launchConfiguration?.noDebug !== true;
    }

    /** Archivos del programa iniciado, calculados una vez por lanzamiento. */
    get sources() {
        const { program } = this.launchConfiguration ?? {};

        if (typeof program !== "string") { return null; }

        return this.#sources ??= this.createDebugSources(program, { isTestRun: this.isTestRun });
    }

    handleMessage(message) {
        if (this.disposed || message?.type !== "request") { return; }

        try {
            this.#handleRequest(message, message.arguments ?? {});
        } catch (error) {
            this.logger.error?.("CLRS debug adapter request failed:", error);
            this.#refuse(message, "La sesión de depuración encontró un error interno.");
            this.#sendTerminated();
        }
    }

    #handleRequest(request, args) {
        switch (request.command) {
            case "initialize":
                return this.#respond(request, CAPABILITIES);
            case "launch":
                this.launchConfiguration = { ...args };
                this.#respond(request);
                return this.#sendEvent("initialized");
            case "setBreakpoints":
                return this.#setBreakpoints(request, args);
            case "setExceptionBreakpoints":
                return this.#respond(request, { breakpoints: [] });
            case "configurationDone":
                return this.#start(request);
            case "threads":
                return this.#respond(request, { threads: this.terminated ? [] : [{ id: THREAD_ID, name: "Programa CLRS" }] });
            case "stackTrace":
                return this.#sendStackTrace(request, args);
            case "scopes":
                return this.#respond(request, { scopes: this.stateStore.getScopes(args.frameId) });
            case "variables":
                return this.#respond(request, { variables: this.#readVariables(args) });
            case "continue":
            case "next":
            case "stepIn":
            case "stepOut":
                return this.#resume(request);
            case "pause":
                return this.#pause(request);
            case "terminate":
            case "disconnect":
                return this.#terminate(request);
            default:
                return this.#refuse(request, `La operación «${request.command}» todavía no está disponible en el depurador CLRS.`);
        }
    }

    #setBreakpoints(request, { source, breakpoints: requested = [] }) {
        const { breakpoints, isChanged } = this.breakpoints.replace(
            source?.path ?? this.launchConfiguration?.program, requested, this.sources);

        if (isChanged && this.isDebugging) { this.execution.control?.setBreakpoints(this.breakpoints.active); }
        this.#respond(request, { breakpoints });
    }

    #sendStackTrace(request, { startFrame = 0, levels = 0 }) {
        const frames = this.stateStore.getStackFrames();

        this.#respond(request, {
            stackFrames: frames.slice(startFrame, levels > 0 ? startFrame + levels : undefined), totalFrames: frames.length
        });
    }

    #readVariables({ variablesReference, filter, start = 0, count = 0 }) {
        return this.stateStore.getVariables(variablesReference, filter).slice(start, count > 0 ? start + count : undefined);
    }

    #resume(request) {
        const { control } = this.execution;

        if (control == null) { return this.#refuse(request, "El proceso CLRS todavía no está disponible para continuar."); }

        // Con varias pulsaciones seguidas, el programa puede estar avanzando ya.
        if (this.stopped) {
            this.stopped = false;
            control[RESUME[request.command]]();
        }

        this.#respond(request, request.command === "continue" ? { allThreadsContinued: true } : undefined);
        this.#sendEvent("continued", { threadId: THREAD_ID, allThreadsContinued: true });
    }

    #pause(request) {
        const { control } = this.execution;

        if (control == null) { return this.#refuse(request, "El proceso CLRS todavía no está disponible para pausarse."); }

        control.pause();
        this.#respond(request);
    }

    #terminate(request) {
        const isWaitingForEnd = this.execution.terminate();

        this.#respond(request);
        // VS Code también se desconecta cuando el programa ya terminó solo.
        if (!this.terminated) { this.#sendOutput("Deteniendo la ejecución CLRS."); }
        if (!isWaitingForEnd) { this.#sendTerminated(); }
    }

    #start(request) {
        if (typeof this.launchConfiguration?.program !== "string") {
            this.#refuse(request, "La configuración de depuración no contiene un programa CLRS.");
            this.#sendTerminated();
            return;
        }

        try {
            this.execution.start({
                ...this.launchConfiguration,
                // Una prueba se detiene al empezar sólo si no pararía en ninguna otra parte.
                // Los puntos de interrupción de otros programas no cuentan.
                stopOnEntry: this.isDebugging &&
                    (this.isTestRun ? !this.breakpoints.canStop : this.launchConfiguration.stopOnEntry),
                __clrsBreakpoints: this.isDebugging ? this.breakpoints.active : []
            });
            this.#respond(request);
            this.#sendOutput(this.isTestRun
                ? "Depurando las pruebas. Aquí aparece lo que escriben."
                : this.isDebugging
                    ? "Depurador CLRS iniciado. La entrada y salida permanecen en la terminal integrada."
                    : "Programa CLRS iniciado sin depurar. La entrada y salida permanecen en la terminal integrada.");
        } catch (error) {
            const isRestricted = error?.code === WORKSPACE_TRUST_REQUIRED;

            if (!isRestricted) { this.logger.error?.("CLRS debug launch failed:", error); }
            this.#refuse(request, isRestricted ? error.message : "No fue posible iniciar el programa CLRS.");
            this.#sendTerminated();
        }
    }

    handleTraceEvent(event) {
        switch (event.type) {
            case "stopped":
                this.stopped = true;
                this.stateStore.update(event.state, this.launchConfiguration?.program, event.location, this.sources);
                this.#sendEvent("stopped", {
                    reason: event.reason,
                    description: describeStop(event.reason, this.isTestRun),
                    threadId: THREAD_ID,
                    allThreadsStopped: true,
                    ...(event.breakpointIds?.length > 0 ? { hitBreakpointIds: [...event.breakpointIds] } : {}),
                    ...(event.text ? { text: event.text } : {})
                });
                break;
            case "output":
                this.#sendEvent("output", {
                    category: event.category ?? "console",
                    output: String(event.output ?? ""),
                    source: this.#describeSource(event.location),
                    ...(event.location?.startLine == null
                        ? {}
                        : { line: event.location.startLine, column: event.location.startColumn ?? 1 })
                });
                break;
            case "end":
                this.#sendOutput(...describeEnd(event.status, {
                    isTestRun: this.isTestRun, wasRequested: this.execution.terminationRequested
                }));
                this.#sendTerminated();
        }
    }

    dispose() {
        if (this.disposed) { return; }

        this.disposed = true;
        this.execution.dispose();
        this.messageEmitter.dispose?.();
        this.onDispose(this);
    }

    /** El archivo de una ubicación del runtime: el programa o un incluido. */
    #describeSource(location) {
        const sourcePath = this.sources?.pathOf(location?.sourceIndex) ?? "";

        return { name: path.basename(sourcePath), path: sourcePath, sourceReference: 0 };
    }

    #sendOutput(text, category = "console") {
        this.#sendEvent("output", { category, output: `${text}\n` });
    }

    #sendTerminated() {
        if (this.terminated) { return; }

        this.terminated = true;
        this.#sendEvent("terminated");
        this.execution.release();
    }

    #respond({ seq, command }, body = undefined) {
        this.#send({ type: "response", request_seq: seq, success: true, command, ...(body === undefined ? {} : { body }) });
    }

    #refuse({ seq, command }, message) {
        this.#send({ type: "response", request_seq: seq, success: false, command, message });
    }

    #sendEvent(event, body = undefined) {
        this.#send({ type: "event", event, ...(body === undefined ? {} : { body }) });
    }

    #send(message) {
        this.messageEmitter.fire({ seq: this.#sequence++, ...message });
    }
}

function describeStop(reason, isTestRun) {
    switch (reason) {
        case "entry":
            return isTestRun ? "Detenido al empezar la prueba." : "Detenido al entrar al programa.";
        case "breakpoint":
            return "Detenido en un punto de interrupción.";
        case "step":
            return "Detenido después de avanzar.";
        default:
            return "Ejecución pausada.";
    }
}

/** @returns {[text: string, category?: string]} */
function describeEnd(status, { isTestRun, wasRequested }) {
    if (status === "correct") {
        return [isTestRun ? "Las pruebas pasaron." : "La ejecución CLRS terminó correctamente."];
    }
    if (status === "cancelled") {
        return [wasRequested ? "La ejecución CLRS fue detenida." : "La ejecución CLRS fue cancelada."];
    }

    return [isTestRun
        ? "Alguna prueba no pasó. El panel de pruebas dice por qué."
        : "La ejecución CLRS terminó con errores. Consulta la terminal para ver el diagnóstico.", "stderr"];
}
