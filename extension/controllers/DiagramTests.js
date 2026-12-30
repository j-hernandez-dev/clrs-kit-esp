import { readTestSteps } from "../../src/api/host/testing.js";
import { describeTestName, isTestFile, isTestFunction } from "../../src/api/shared/standard-library.js";
import { NodeTypes } from "../../src/api/shared/syntax.js";
import { toSingleLine } from "../testing/TestMessages.js";

const FAILURES = new Set(["failed", "errored", "timed-out"]);
/** Cómo termina la reproducción de cada prueba. Las que no están aquí, con un error. */
const TRACE_STATUS = Object.freeze({ passed: "correct", skipped: "cancelled" });
// El valor que nombra un caso puede ser un texto muy largo.
const MAXIMUM_LABEL = 200;
const MISSING_STEPS = "Sus pasos no se guardaron, porque las pruebas de este archivo dan demasiados. " +
    "Para verlos, ejecuta sólo esta prueba desde el panel de pruebas.";

/**
 * Las pruebas del archivo que muestra el diagrama, con su último resultado, y
 * cuál se está viendo. Los casos aparecen al ejecutar, porque los calcula una
 * función del programa.
 *
 * Al ejecutar se elige la primera que no pasa. Si todas pasan, sigue la que se
 * veía, o la primera de las que se ejecutaron. Lo que elige una persona vale
 * hasta la siguiente ejecución.
 *
 * @typedef {{ id: string, name: string, label: string, status: string, message: string|null, hasSteps: boolean }} DiagramTest
 */
export class DiagramTests {
    #store;
    #document = null;
    #declared = [];
    // Por documento: al volver a un archivo se ve la misma prueba.
    #preferences = new Map();
    // Los pasos que ya tiene la vista. Pueden ser miles y casi nunca cambian.
    #shownTrace = null;

    /** @param {import("../testing/TestResultStore.js").TestResultStore|null} resultStore */
    constructor(resultStore = null) {
        this.#store = resultStore;
    }

    /** El panel muestra otro documento. */
    start(document) {
        this.#document = document;
        this.#declared = [];
        this.#shownTrace = null;
    }

    get isActive() {
        return this.#store != null && isTestFile(this.#document?.filePath);
    }

    /** Las pruebas que declara el documento. Con un error de sintaxis se conservan las que había. */
    update({ ast }) {
        if (this.isActive && ast != null) {
            const names = ast.statements
                .filter(({ type, identifier }) => type === NodeTypes.FUNCTION_DECLARATION && isTestFunction(identifier.name))
                .map(({ identifier }) => identifier.name);

            // Un nombre repetido es un error del programa, pero se dibuja.
            this.#declared = [...new Set(names)].map(name => ({ name, title: describeTestName(name) }));
        }
    }

    /** Si esos resultados son del texto que se ve. */
    matches({ sourcePath, documentVersion = null }) {
        return this.#document?.matchesExecutionTrace?.({ sourcePath, documentVersion }) ?? true;
    }

    /** Elige una prueba de la lista. */
    choose(id) {
        const test = this.#list().find(item => item.id === id);

        if (test != null) {
            this.#remember({ id, name: test.name, chosenIn: this.#readResults()?.run ?? null });
        }
    }

    /**
     * Lo que cambia en la vista. `trace` son los pasos de la prueba elegida, o null
     * si no se ha ejecutado; falta si la vista ya los tiene.
     *
     * @param {any} execution la última de ▶, sea o no de este archivo
     * @param {{ isInitial?: boolean }} [options] `isInitial`: la vista empieza de cero
     * @returns {{ isRunning: boolean, selected: string|null, tests: readonly DiagramTest[], trace?: any }}
     */
    describe(execution = null, { isInitial = false } = {}) {
        const results = this.#readResults();
        const items = this.#list(results);
        const selected = this.#select(items, results);
        const run = execution != null && this.matches(execution) ? execution : null;
        const isRunning = run?.status === "running";
        // Sin ningún resultado, lo que se puede decir es cómo terminó la ejecución.
        const outcome = selected?.result ??
            (run == null || isRunning || items.some(({ result }) => result != null) ? null : run);
        const shown = outcome == null ? null : `${outcome.traceId ?? outcome.id}`;
        const isKnown = !isInitial && shown === this.#shownTrace;

        this.#shownTrace = shown;

        return {
            isRunning,
            selected: selected?.id ?? null,
            tests: items.map(({ id, name, title, result }) => ({
                id, name,
                label: shorten(result?.caseName == null ? title : `${title} · ${result.caseName}`),
                status: result?.status ?? "idle",
                message: describeResult(result),
                hasSteps: (result?.steps?.steps.length ?? 0) > 0
            })),
            ...(isKnown ? {} : { trace: outcome == null ? null : createTrace(outcome) })
        };
    }

    #readResults() {
        const results = this.#store?.getSnapshot(this.#document?.filePath) ?? null;

        return results != null && this.matches(results) ? results : null;
    }

    /** En el orden del archivo, y los casos, en el de sus datos. */
    #list(results = this.#readResults()) {
        return this.#declared.flatMap(({ name, title }) => {
            const found = (results?.results ?? [])
                .filter(result => result.name === name)
                .toSorted((left, right) => left.caseIndex - right.caseIndex);

            return found.length === 0
                ? [{ id: name, name, title, result: null }]
                : found.map(result => ({ id: result.caseIndex == null ? name : `${name}#${result.caseIndex}`, name, title, result }));
        });
    }

    #select(items, results) {
        const preference = this.#preferences.get(this.#document?.documentUri);
        // Antes de tener sus casos, o si desaparece, la de la misma función.
        const current = items.find(({ id }) => id === preference?.id) ?? items.find(({ name }) => name === preference?.name);

        if (results == null || (current != null && preference.chosenIn === results.run)) {
            return current ?? items[0];
        }

        const recent = items.filter(({ result }) => result?.run === results.run);
        const next = recent.find(({ result }) => FAILURES.has(result.status)) ??
            // Mientras falten resultados, la que se veía todavía puede tener el suyo.
            (results.isRunning || recent.length === 0 || recent.includes(current) ? current : recent[0]) ??
            items[0];

        if (next != null && next !== current) { this.#remember({ id: next.id, name: next.name, chosenIn: null }); }

        return next;
    }

    #remember(preference) {
        this.#preferences.set(this.#document?.documentUri, preference);
    }
}

/** Los pasos de un resultado, o la ejecución que no llegó a dar ninguno. */
function createTrace({ id, traceId, status, steps }) {
    const recorded = traceId == null ? steps : null;

    return {
        traceId: traceId ?? `prueba-${id}`,
        // Empieza y termina en su función: el flujo global no interviene.
        isTest: true,
        status: traceId == null ? TRACE_STATUS[status] ?? "error" : status,
        steps: recorded == null ? [] : readTestSteps(recorded),
        truncated: recorded?.isTruncated === true,
        maxSteps: recorded?.steps.length ?? 0
    };
}

/** Por qué no pasó, en una línea, o por qué no hay pasos que ver. */
function describeResult(result) {
    if (result == null) {
        return null;
    }

    const message = result.message ? toSingleLine(result.message) : null;

    if (result.status === "skipped") {
        return message == null ? "Prueba omitida." : `Omitida: ${message}`;
    }

    return message ?? (result.steps == null ? MISSING_STEPS : null);
}

function shorten(label) {
    return label.length <= MAXIMUM_LABEL ? label : `${label.slice(0, MAXIMUM_LABEL)}…`;
}
