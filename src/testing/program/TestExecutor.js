import { guiTestPreparationDiagnostic, prepareCLRSTestRuntime } from "../execution/CLRSTestRuntimePreparation.js";
import { readTestProgram } from "./TestProgramReader.js";
import { TEST_SESSION_LIMITS, TestSessionStatus } from "./TestSessionProcess.js";

export const TestStatus = Object.freeze({
    PASSED: "passed",
    FAILED: "failed",
    // El programa se detuvo por algo que no es una afirmación.
    ERRORED: "errored",
    TIMED_OUT: "timed-out",
    SKIPPED: "skipped"
});

/** Lo que puede tardar un archivo completo. */
export const TEST_FILE_LIMIT_MS = 300000;

/**
 * Ejecuta las pruebas de un archivo y entrega los resultados según terminan.
 * Es el mismo para la terminal y para el editor, así que no conoce a ninguno.
 *
 * Usa un proceso para todo el archivo. Si un caso queda atrapado en un ciclo o
 * detiene el proceso, sólo se pierde ese: otro proceso sigue con el siguiente.
 * Un programa gráfico usa un proceso por caso, para no compartir GTK.
 *
 * @typedef {import("./TestTags.js").Location & { sourcePath: string|null, sourceName: string|null }} TestLocation
 *   `sourceName` nombra un archivo incluido; es null si es el de las pruebas.
 * @typedef {{
 *   name: string, title: string, caseIndex: number|null, caseName: string|null, status: string,
 *   message: string|null, location: TestLocation|null, output: string, durationMs: number
 * }} TestResult
 *   `caseIndex` y `caseName` son null si la prueba no tiene parámetros, o si no
 *   se pudo ejecutar ninguno de sus casos. `message` puede tener varias líneas.
 */
export class TestExecutor {

    /**
     * @param {{
     *   generator: { generateTestProgram: Function }, sessionProcess: { run: Function },
     *   runtimePreparation?: any, now?: () => number
     * }} options
     */
    constructor({ generator, sessionProcess, runtimePreparation = null, now = Date.now }) {
        this.generator = generator;
        this.sessionProcess = sessionProcess;
        this.runtimePreparation = runtimePreparation;
        this.stepMs = sessionProcess.limits?.stepMs ?? TEST_SESSION_LIMITS.stepMs;
        this.now = now;
    }

    /**
     * @param {{
     *   program: {
     *     ast: any, rootAST: any, semanticModel: any, sourceCode: string, sourcePath: string|null,
     *     sources?: { ids: readonly string[], names: readonly string[] }|null
     *   },
     *   selection?: readonly { name: string, cases?: readonly number[]|null }[]|null,
     *   workingDirectory?: string|null, signal?: AbortSignal|null,
     *   onStart?: (test: { name: string, title: string, caseIndex: number|null, caseName: string|null }) => void,
     *   onResult?: (result: TestResult) => void
     * }} request
     * `program` ya está analizado y no tiene errores. `ast` reúne sus archivos y
     * `rootAST` es sólo el de las pruebas. Sin `selection` se ejecutan todas.
     * @returns {Promise<{ isCancelled: boolean, results: readonly TestResult[], durationMs: number }>}
     */
    async execute(request) {
        const run = new TestRun(request, this);

        return run.execute();
    }
}

class TestRun {
    #program;
    #services;
    #request;
    #results = [];
    // Las pruebas que faltan. La primera avanza caso por caso.
    #pending;

    constructor(request, services) {
        this.#request = request;
        this.#program = request.program;
        this.#services = services;
        this.#pending = selectTests(readTestProgram({ ast: this.#program.rootAST, sourceCode: this.#program.sourceCode }).tests,
            request.selection ?? null);
    }

    async execute() {
        const startedAt = this.#services.now();
        const { signal = null } = this.#request;

        const prepared = this.#pending.length === 0 || signal?.aborted ? null : await this.#prepare();

        while (prepared != null && this.#pending.length > 0 && !signal?.aborted) {
            if (this.#services.now() - startedAt > TEST_FILE_LIMIT_MS) {
                this.#failPending({ message: `No se ejecutó: las pruebas de este archivo superaron ${TEST_FILE_LIMIT_MS / 60000} minutos.` });
                break;
            }
            await this.#runSession(prepared, TEST_FILE_LIMIT_MS - (this.#services.now() - startedAt));
        }

        return Object.freeze({
            isCancelled: signal?.aborted === true && this.#pending.length > 0,
            results: Object.freeze(this.#results),
            durationMs: this.#services.now() - startedAt
        });
    }

    /** El programa listo para el proceso, o null si no se pudo preparar. */
    async #prepare() {
        const { ast, semanticModel, sources = null } = this.#program;
        const { signal = null } = this.#request;

        try {
            const { runtimeContext, processOptions } = await prepareCLRSTestRuntime(
                this.#services.runtimePreparation, semanticModel, signal);
            const programCode = this.#services.generator.generateTestProgram(ast, {
                functions: this.#pending.flatMap(({ test }) => [test.name, test.casesFunction].filter(Boolean)),
                semanticModel, sources,
                ...(runtimeContext == null ? {} : { runtimeContext })
            });

            return { programCode, processOptions };
        } catch (error) {
            const diagnostic = guiTestPreparationDiagnostic(error);

            if (signal?.aborted) { return null; }
            if (diagnostic == null) { throw error; }
            this.#failPending({ message: diagnostic.message });
            return null;
        }
    }

    /** Un proceso: hasta el final, o hasta que un caso lo detenga. */
    async #runSession({ programCode, processOptions }, limitMs) {
        const entries = [...this.#pending];
        const before = this.#results.length;
        let step = null;
        let loadFailure = null;

        const { status, errorOutput } = await this.#services.sessionProcess.run({
            ...processOptions,
            programCode,
            workingDirectory: this.#request.workingDirectory ?? null,
            signal: this.#request.signal ?? null,
            plan: { isSingle: processOptions.gui === true, limitMs, tests: entries.map(toPlannedTest) },
            onMessage: message => {
                // Lo que llega después de cancelar ya no interesa a nadie.
                if (this.#request.signal?.aborted) { return; }
                step = null;
                if (message.type === "load-failed") {
                    loadFailure = message;
                } else if (message.type === "result") {
                    this.#finish(entries[message.test], message);
                } else if (message.type !== "end") {
                    step = { ...message, entry: entries[message.test] };
                    if (message.type === "run") { this.#announce(step); }
                }
            }
        });

        // Ctrl+C también llega al proceso de las pruebas, que puede cerrarse por su cuenta.
        if (status === TestSessionStatus.CANCELLED || this.#request.signal?.aborted) { return; }
        if (loadFailure != null) {
            this.#failPending({
                location: loadFailure.location,
                message: `No se pudo cargar el programa. ${loadFailure.message}`
            });
        } else if (step != null) {
            this.#interrupt(step, status === TestSessionStatus.TIMED_OUT, errorOutput);
        } else if (this.#results.length === before) {
            this.#failPending({ message: "No fue posible iniciar el proceso de las pruebas." });
        }
    }

    /** El proceso se detuvo durante un paso: se sabe cuál era y no se repite. */
    #interrupt({ type, entry, position, total, caseIndex = null, caseName = null }, isTimeout, errorOutput) {
        const seconds = this.#services.stepMs / 1000;
        const reason = isTimeout
            ? `superó ${seconds} ${seconds === 1 ? "segundo" : "segundos"} y se detuvo. Revisa si hay un ciclo que no termina.`
            : /heap out of memory|Allocation failed/u.test(errorOutput)
                ? "agotó la memoria. Revisa si hay un arreglo que crece sin parar."
                : "terminó de forma inesperada.";

        if (type === "load") {
            this.#failPending({
                status: isTimeout ? TestStatus.TIMED_OUT : TestStatus.ERRORED,
                message: `El código escrito fuera de las funciones, que se ejecuta al cargar el archivo, ${reason}`
            });
            return;
        }

        const isRunning = type === "run";

        this.#finish(entry, {
            status: isTimeout ? TestStatus.TIMED_OUT : TestStatus.ERRORED,
            message: isRunning
                ? `La prueba ${reason}`
                : `«${entry.test.casesFunction}», que da los casos, ${reason}`,
            location: null, output: "", durationMs: isTimeout ? this.#services.stepMs : 0,
            isWholeTest: !isRunning, position, total, caseIndex, caseName
        });
    }

    #announce({ entry, caseIndex, caseName }) {
        const { name, title } = entry.test;

        this.#request.onStart?.(Object.freeze({ name, title, caseIndex, caseName }));
    }

    /** Registra un resultado y avanza al caso siguiente. */
    #finish(entry, { isWholeTest, position, total, ...outcome }) {
        if (isWholeTest || position + 1 >= total) {
            this.#pending.splice(this.#pending.indexOf(entry), 1);
        } else {
            entry.position = position + 1;
        }
        this.#publish(entry.test, outcome);
    }

    /** Ninguna de las que faltan se puede ejecutar, y por lo mismo. */
    #failPending({ status = TestStatus.ERRORED, message, location = null }) {
        for (const { test } of this.#pending.splice(0)) {
            this.#publish(test, { status, message, location });
        }
    }

    #publish(test, { status, message, location, output = "", durationMs = 0, caseIndex = null, caseName = null }) {
        const result = Object.freeze({
            name: test.name,
            title: test.title,
            caseIndex,
            caseName,
            status,
            message: message ?? null,
            location: this.#locate(location, status, test),
            output,
            durationMs: Math.max(0, durationMs)
        });

        this.#results.push(result);
        this.#request.onResult?.(result);
    }

    /** Dónde ocurrió, con la ruta de su archivo. Si no se sabe, es la prueba. */
    #locate(location, status, test) {
        if (status === TestStatus.PASSED) {
            return null;
        }

        const { startLine, startColumn, endLine, endColumn, sourceIndex } = location ?? test.nameLocation;

        return Object.freeze({
            sourcePath: this.#program.sources?.ids[sourceIndex] ?? this.#program.sourcePath,
            sourceName: this.#program.sources?.names[sourceIndex] ?? null,
            startLine, startColumn, endLine, endColumn
        });
    }
}

function selectTests(tests, selection) {
    const chosen = new Map((selection ?? []).map(({ name, cases = null }) => [name, cases]));

    return tests
        .filter(({ name }) => selection == null || chosen.has(name))
        .map(test => ({
            test,
            position: 0,
            // Elegir los casos sólo tiene sentido si la prueba los recibe.
            cases: test.casesFunction == null ? null : chosen.get(test.name)?.toSorted((left, right) => left - right) ?? null
        }))
        .filter(({ cases }) => cases == null || cases.length > 0);
}

function toPlannedTest({ test, cases, position }) {
    return { name: test.name, casesFunction: test.casesFunction, parameterCount: test.parameters.length, cases, position };
}
