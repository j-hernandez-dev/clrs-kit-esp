const DEBUG_RESULT_GRACE_MS = 750;
const START_FAILED = "VS Code no pudo iniciar la sesión de depuración.";

/** Correlaciona las dos fuentes de evidencia por el lanzamiento, no por la ruta CLRS. */
export class CLRSTestDebugSession {
    constructor({ debug, traces, schedule, cancelSchedule, onError, onFinish }) {
        Object.assign(this, { debug, traces, schedule, cancelSchedule, onError, onFinish });
        this.resources = [];
        this.nativeSession = null;
        this.traceId = null;
        this.timer = null;
        this.started = false;
        this.cancelled = false;
        this.settled = false;
        this.completion = new Promise(resolve => { this.resolve = resolve; });
    }

    start({ configuration, folder, token }) {
        const runId = configuration.__clrsTestRunId;
        this.resources.push(
            this.traces.subscribe(event => {
                if (event?.type === "start" && event.binding?.testRunId === runId && this.traceId == null) {
                    this.traceId = event.trace.traceId;
                } else if (event?.type === "test-result" && this.traceId != null && event.traceId === this.traceId) {
                    this.finish({ kind: "result", event });
                }
            }),
            this.debug.onDidStartDebugSession(session => {
                if (session?.configuration?.__clrsTestRunId !== runId) { return; }
                this.nativeSession = session;
                if (this.cancelled) { this.cancel(); }
            }),
            this.debug.onDidTerminateDebugSession(session => {
                if (session?.configuration?.__clrsTestRunId !== runId || this.settled || this.timer != null) { return; }
                this.timer = this.schedule(() => this.finish({
                    kind: "error",
                    message: "La sesión terminó sin producir un resultado de prueba."
                }), DEBUG_RESULT_GRACE_MS);
            })
        );
        const subscription = token?.onCancellationRequested?.(() => this.cancel());
        if (this.settled) { subscription?.dispose?.(); }
        else { this.resources.push(subscription); }

        if (token?.isCancellationRequested === true) { this.cancel(); }

        // Captura también los fallos síncronos de los puertos del Host.
        void Promise.resolve().then(() => {
            if (this.settled) { return false; }
            this.started = true;
            return this.debug.startDebugging(folder, configuration);
        }).then(started => {
            if (!this.settled && started !== true) { this.failStart(); }
        }).catch(error => {
            if (!this.settled) {
                if (!this.cancelled) { this.onError(error); }
                this.failStart();
            }
        });

        return this.completion;
    }

    failStart() {
        this.finish(this.cancelled ? { kind: "cancelled" } : { kind: "error", message: START_FAILED });
    }

    cancel() {
        if (this.settled) { return; }
        this.cancelled = true;
        if (this.nativeSession != null) {
            const session = this.nativeSession;
            void Promise.resolve().then(() => this.debug.stopDebugging(session)).catch(this.onError);
            this.finish({ kind: "cancelled" });
        } else if (!this.started) {
            this.finish({ kind: "cancelled" });
        }
    }

    finish(outcome) {
        if (this.settled) { return; }
        this.settled = true;
        if (this.timer != null) { this.cancelSchedule(this.timer); }
        for (const resource of this.resources) { resource?.dispose?.(); }
        this.resources.length = 0;
        this.onFinish();
        this.resolve(outcome);
    }
}
