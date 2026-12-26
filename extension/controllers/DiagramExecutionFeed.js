import { DiagramTests } from "./DiagramTests.js";

// Lo que llega seguido de una ejecución se envía junto.
const FLUSH_MS = 40;
const UNNAMED_SOURCE = "un archivo incluido";

/**
 * Lo que la vista enseña de una ejecución: los pasos de un programa, las pruebas
 * del archivo con los pasos de la elegida, y la cobertura. Sólo de la revisión
 * que se ve.
 */
export class DiagramExecutionFeed {
    #binding = null;
    #pendingSteps = [];
    #stepsTimer = null;
    #testsTimer = null;
    #subscriptions;

    constructor({ executionTraceService, testCoverageStore = null, testResultStore = null, logger }) {
        this.executionTraceService = executionTraceService;
        this.testCoverageStore = testCoverageStore;
        this.logger = logger;
        this.tests = new DiagramTests(testResultStore);
        this.#subscriptions = [
            executionTraceService.subscribe(event => this.#forward(event)),
            testCoverageStore?.subscribe(() => this.#postCoverage()),
            testResultStore?.subscribe(sourcePath => {
                if (this.tests.matches({ sourcePath })) { this.#scheduleTests(); }
            })
        ];
    }

    /** El panel muestra otro documento, o ninguno. */
    bind(binding) {
        this.#clearTimers();
        this.#pendingSteps = [];
        this.#binding = binding;
        if (binding != null) { this.tests.start(binding.document); }
    }

    /** Todo lo que se sabe de la revisión actual, para una vista que empieza de cero. */
    post() {
        if (this.tests.isActive) {
            this.postTests({ isInitial: true });
        } else {
            const trace = this.executionTraceService.getSnapshot();

            if (trace) {
                this.#send({ type: "execution-trace", trace: this.#matches(trace) ? localizeTraceSteps(trace) : null });
            }
        }

        this.#postCoverage();
    }

    /** Las pruebas del archivo y los pasos de la elegida: sustituyen a la traza de un programa. */
    postTests(options) {
        const { trace, ...tests } = this.tests.describe(this.executionTraceService.getSnapshot(), options);

        return this.#send({
            type: "diagram-tests", ...tests, ...(trace === undefined ? {} : { trace: localizeTraceSteps(trace) })
        });
    }

    chooseTest(id) {
        this.tests.choose(id);

        return this.postTests();
    }

    dispose() {
        for (const subscription of this.#subscriptions) { subscription?.dispose?.(); }
        this.#subscriptions = [];
        this.bind(null);
    }

    #matches(result) {
        return this.#binding?.document.matchesExecutionTrace?.(result) ?? true;
    }

    #send(message) {
        return this.#binding?.post({ ...message, documentVersion: this.#binding.version }) ?? false;
    }

    #forward(event) {
        if (this.#binding == null || !this.#matches(event.trace ?? event)) { return; }

        // De sus pruebas llegan resultados completos, y no pasos sueltos.
        if (this.tests.isActive) {
            this.#scheduleTests();
        } else if (event.type === "step") {
            this.#pendingSteps.push(event);
            this.#stepsTimer ??= setTimeout(() => this.#flushSteps(), FLUSH_MS);
        } else {
            this.#flushSteps();
            this.#sendEvent(event);
        }
    }

    #flushSteps() {
        clearTimeout(this.#stepsTimer);
        this.#stepsTimer = null;

        const events = this.#pendingSteps.splice(0);

        if (events.length === 0 || !this.#matches(events[0])) { return; }

        const [{ traceId, sourcePath, documentVersion }] = events;

        this.#sendEvent({ type: "steps", traceId, sourcePath, documentVersion, steps: events.map(({ step }) => step) });
    }

    #sendEvent(event) {
        Promise.resolve(this.#send({ type: "execution-event", event: localizeExecutionEvent(event) }))
            .catch(error => this.logger.error?.("Error forwarding CLRS execution trace:", error));
    }

    #scheduleTests() {
        if (this.#binding == null || !this.tests.isActive) { return; }

        this.#testsTimer ??= setTimeout(() => {
            this.#testsTimer = null;
            this.postTests();
        }, FLUSH_MS);
    }

    #postCoverage() {
        if (this.testCoverageStore == null || this.#binding == null) { return; }

        const snapshot = this.testCoverageStore.getSnapshot(this.#binding.document.filePath) ?? null;

        this.#send({
            type: "test-coverage",
            coverage: snapshot != null && this.#matches(snapshot)
                ? { revision: snapshot.revision, ...snapshot.coverage }
                : null
        });
    }

    #clearTimers() {
        clearTimeout(this.#stepsTimer);
        clearTimeout(this.#testsTimer);
        this.#stepsTimer = null;
        this.#testsTimer = null;
    }
}

/**
 * El diagrama dibuja solo el documento: un paso de un archivo incluido se
 * cuenta y dice de qué archivo es, pero llega sin ubicación porque no tiene
 * nodo en este diagrama.
 */
function localizeStep(step) {
    return step?.location?.sourceIndex == null
        ? step
        : { ...step, location: null, sourceName: step.sourceName ?? UNNAMED_SOURCE };
}

export function localizeTraceSteps(trace) {
    return Array.isArray(trace?.steps) ? { ...trace, steps: trace.steps.map(localizeStep) } : trace;
}

export function localizeExecutionEvent(event) {
    switch (event?.type) {
        case "start":
            return { ...event, trace: localizeTraceSteps(event.trace) };
        case "steps":
            return { ...event, steps: event.steps.map(localizeStep) };
        case "step":
            return { ...event, step: localizeStep(event.step) };
        default:
            return event;
    }
}
