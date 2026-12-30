/**
 * Vincula una única instancia DAP a su propio control y canal de traza.
 * Una ruta de archivo no es identidad de ejecución.
 */
export class CLRSDebugExecutionSession {
    constructor({ traceService, launch, onEvent }) {
        this.traceService = traceService;
        this.launch = launch;
        this.onEvent = onEvent;
        this.owner = Symbol("CLRS DAP launch");
        this.traceId = null;
        this.control = null;
        this.subscription = null;
        this.started = false;
        this.terminationRequested = false;
    }

    start(configuration) {
        if (this.started) { throw new Error("La sesión DAP ya fue iniciada."); }
        this.started = true;
        this.subscription = this.traceService.subscribe(event => {
            if (event?.type === "start") {
                if (event.binding?.owner === this.owner && this.traceId == null) {
                    this.traceId = event.trace.traceId;
                }
                return;
            }

            if (this.traceId != null && event?.traceId === this.traceId) {
                this.onEvent(event);
            }
        });

        try {
            const run = this.launch(configuration, this.owner);
            if (this.subscription != null) {
                this.traceId ??= run?.trace?.traceId ?? null;
                this.control = run?.controlSession ?? null;
            }
        } catch (error) {
            this.release();
            throw error;
        }
    }

    terminate() {
        if (!this.control) { return false; }
        if (!this.terminationRequested) {
            this.terminationRequested = true;
            this.traceService.requestCancellation?.(this.traceId);
            this.control.terminate();
        }
        return true;
    }

    release() {
        this.subscription?.dispose?.();
        this.subscription = null;
        this.control = null;
    }

    dispose() {
        try { this.terminate(); }
        finally { this.release(); }
    }
}
