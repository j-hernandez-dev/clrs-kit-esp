import { normalizeExecutionFlow } from "./ExecutionFlowEvent.js";

const RUNNING = "running";

/** Cuántos pasos cuenta el SDK de un programa, que después sigue sin ellos. */
const MAXIMUM_STEPS = 100_000;

/**
 * Por dónde pasó el último programa que se ejecutó, y avisa según ocurre a quien lo muestra.
 *
 * @typedef {{ index: number, location: any|null, sourceName?: string, flow?: any }} ExecutionStep
 *   `sourceName` es el archivo incluido donde ocurre; `flow`, si además entra o sale de una función o espera algo.
 * @typedef {{
 *   traceId: string, sourcePath: string, documentVersion: number|null, status: "running"|"correct"|"error"|"cancelled",
 *   steps: readonly ExecutionStep[], truncated: boolean, maxSteps: number
 * }} ExecutionTrace
 */
export class ExecutionTraceService {
    #listeners = new Set();
    #trace = null;
    #sourceNames = null;
    #count = 0;

    /**
     * Empieza a ejecutarse un programa. El anterior deja de contar.
     *
     * @param {{ sourcePath: string, documentVersion?: number|null }} program
     * @returns {string} la clave con la que se cuenta lo que ocurre en él
     */
    start({ sourcePath, documentVersion = null }) {
        const traceId = `execution-${this.#count += 1}`;

        this.#sourceNames = null;
        this.#trace = { traceId, sourcePath, documentVersion, status: RUNNING, steps: [], truncated: false, maxSteps: MAXIMUM_STEPS };
        this.#emit({ type: "start", trace: this.getSnapshot() });

        return traceId;
    }

    /** Lo que cuenta `SdkTrace` y cómo terminó el programa. No hace nada si ya no es el que se sigue. */
    accept(traceId, event) {
        const trace = this.#trace;

        if (trace?.traceId !== traceId || trace.status !== RUNNING) { return; }

        const { sourcePath, documentVersion } = trace;
        const tell = (type, details) => this.#emit({ type, traceId, sourcePath, documentVersion, ...details });

        switch (event.type) {
            case "start":
                this.#sourceNames = event.sourceNames;
                break;
            case "location":
            case "execution-flow":
                tell("step", { step: this.#addStep(event) });
                break;
            case "truncated":
                trace.truncated = true;
                tell("truncated", { maxSteps: MAXIMUM_STEPS });
                break;
            // Una prueba completa, con sus pasos. Quien muestra los resultados los guarda.
            case "test":
                tell("test", { result: event.result });
                break;
            case "end":
                trace.status = event.status;
                tell("end", { status: event.status, truncated: trace.truncated });
        }
    }

    /** @returns {ExecutionTrace|null} lo que se sabe hasta ahora */
    getSnapshot() {
        return this.#trace == null ? null : { ...this.#trace, steps: [...this.#trace.steps] };
    }

    subscribe(listener) {
        this.#listeners.add(listener);

        return { dispose: () => { this.#listeners.delete(listener); } };
    }

    dispose() {
        this.#listeners.clear();
        this.#trace = null;
    }

    #addStep({ location, flow }) {
        const { steps } = this.#trace;
        const sourceName = this.#sourceNames?.[location?.sourceIndex];
        const step = Object.freeze({
            index: steps.length,
            location,
            ...(sourceName == null ? {} : { sourceName }),
            ...(flow == null ? {} : { flow: normalizeExecutionFlow(flow) })
        });

        steps.push(step);

        return step;
    }

    #emit(event) {
        this.#listeners.forEach(listener => listener(event));
    }
}
