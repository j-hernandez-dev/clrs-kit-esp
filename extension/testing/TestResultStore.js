import { sourcePathKey } from "../../src/api/host/language.js";
import { isTestFile } from "../../src/api/shared/standard-library.js";

// Entre todos los archivos. Cada prueba guarda como mucho `ExecutionStepLimit.TEST`.
const STEP_LIMIT = 1_000_000;

/**
 * El último resultado de cada prueba, con sus pasos, mientras dure la ventana.
 * Llegan del panel de pruebas y de ▶, y los muestra el diagrama.
 *
 * @typedef {Readonly<{
 *   id: number, run: number, name: string, title: string, caseIndex: number|null, caseName: string|null,
 *   status: string, message: string|null, steps: import("../../src/testing/TestSteps.js").RecordedSteps|null
 * }>} StoredResult `id` es distinto cada vez que se ejecuta la prueba.
 * @typedef {Readonly<{
 *   sourcePath: string, documentVersion: number|null, run: number, isRunning: boolean, results: readonly StoredResult[]
 * }>} FileResults
 *   `documentVersion` es la del documento que se ejecutó y `run`, la última
 *   ejecución: los resultados de otra anterior siguen valiendo si no se repitieron.
 */
export class TestResultStore {
    // En el orden en que se ejecutaron.
    #files = new Map();
    #listeners = new Set();
    #runCount = 0;
    #resultCount = 0;

    /**
     * Empieza una ejecución. Los resultados que va a dar de nuevo dejan de valer.
     *
     * @param {{
     *   sourcePath: string, documentVersion?: number|null,
     *   selection?: readonly { name: string, cases?: readonly number[]|null }[]|null
     * }} run `selection` son las pruebas elegidas, o null si son todas.
     */
    begin({ sourcePath, documentVersion = null, selection = null }) {
        const key = sourcePathKey(sourcePath);
        const known = this.#files.get(key);
        const isChosen = result => selection.some(({ name, cases = null }) =>
            name === result.name && (cases == null || cases.includes(result.caseIndex)));
        const kept = selection == null || known?.documentVersion !== documentVersion
            ? []
            : [...known.results].filter(([, result]) => !isChosen(result));

        this.#files.delete(key);
        this.#files.set(key, {
            sourcePath, documentVersion, run: ++this.#runCount, isRunning: true, results: new Map(kept),
            stepCount: kept.reduce((sum, [, result]) => sum + countSteps(result), 0)
        });
        this.#notify(sourcePath);
    }

    /** Guarda cómo terminó una prueba de la ejecución en curso. */
    record({ sourcePath, documentVersion = null }, { name, title, caseIndex, caseName, status, message, steps = null }) {
        const file = this.#files.get(sourcePathKey(sourcePath));

        // Otra ejecución, con otro texto, pudo empezar antes de que esta terminara.
        if (file == null || file.documentVersion !== documentVersion) { return; }

        const key = `${name}#${caseIndex}`;
        const result = Object.freeze({
            id: ++this.#resultCount, run: file.run, name, title, caseIndex, caseName, status, message, steps
        });

        file.stepCount += countSteps(result) - countSteps(file.results.get(key));
        file.results.set(key, result);
        this.#discardOldest();
        this.#notify(sourcePath);
    }

    end({ sourcePath }) {
        const file = this.#files.get(sourcePathKey(sourcePath));

        if (file?.isRunning) {
            file.isRunning = false;
            this.#notify(sourcePath);
        }
    }

    /** Recibe los resultados que ▶ envía por la traza de la ejecución. */
    follow(traceService) {
        return traceService.subscribe(event => {
            switch (event.type) {
                case "start":
                    if (isTestFile(event.trace.sourcePath)) { this.begin(event.trace); }
                    break;
                case "test":
                    this.record(event, event.result);
                    break;
                case "end":
                    this.end(event);
            }
        });
    }

    /** @returns {FileResults|null} */
    getSnapshot(sourcePath) {
        const file = this.#files.get(sourcePathKey(sourcePath));

        if (file == null) {
            return null;
        }

        const { documentVersion, run, isRunning, results } = file;

        return Object.freeze({ sourcePath: file.sourcePath, documentVersion, run, isRunning, results: Object.freeze([...results.values()]) });
    }

    /** Avisa con la ruta del archivo que cambió. */
    subscribe(listener) {
        this.#listeners.add(listener);

        return Object.freeze({ dispose: () => { this.#listeners.delete(listener); } });
    }

    dispose() {
        this.#files.clear();
        this.#listeners.clear();
    }

    /** Los pasos ocupan memoria: se olvidan los archivos que hace más que no se ejecutan. */
    #discardOldest() {
        let total = [...this.#files.values()].reduce((sum, { stepCount }) => sum + stepCount, 0);

        for (const [key, file] of this.#files) {
            if (total <= STEP_LIMIT || this.#files.size === 1) { return; }
            total -= file.stepCount;
            this.#files.delete(key);
            this.#notify(file.sourcePath);
        }
    }

    #notify(sourcePath) {
        for (const listener of this.#listeners) {
            try {
                listener(sourcePath);
            } catch {
                // Una vista con problemas no impide que las demás se enteren.
            }
        }
    }
}

function countSteps(result) {
    return result?.steps?.steps.length ?? 0;
}
