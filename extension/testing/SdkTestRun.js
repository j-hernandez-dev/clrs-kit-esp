import { ApplicationError } from "../../src/api/shared/application.js";
import { DebugConnection } from "../sdk/DebugConnection.js";
import { describeEarlyEnd } from "../sdk/SdkProcess.js";
import { SdkTrace } from "../sdk/SdkTrace.js";

/** Lo que se pide siempre: cómo termina cada prueba y sus pasos, para verlos en el diagrama. */
const REPORTS = Object.freeze(["results", "steps"]);

/**
 * @typedef {{
 *   sourcePath: string, sourceName: string|null, startLine: number, startColumn: number, endLine: number, endColumn: number
 * }} TestPlace `sourceName` nombra un archivo incluido; es null si es el de las pruebas.
 * @typedef {{
 *   name: string, title: string, caseIndex: number|null, caseName: string|null, status: string, message: string|null,
 *   location: TestPlace|null, output: string, durationMs: number, coverage: readonly number[]|null, steps: any
 * }} TestResult
 *   `location` es null si no se sabe dónde ocurrió. `coverage` son ternas: la posición de un punto, las veces que se
 *   pasó por él y, si es una condición, las que no se cumplió.
 * @typedef {{
 *   program: string, folder: string, unsaved: readonly { path: string, text: string }[],
 *   selection: readonly { name: string, cases: readonly number[]|null }[]|null, measuresCoverage?: boolean
 * }} TestRequest
 *   `program` es el archivo de pruebas y `folder`, de donde parten los archivos que usa. `unsaved` es lo que hay escrito
 *   sin guardar. Sin `selection` se ejecutan todas.
 * @typedef {{
 *   problems: readonly { message: string, location: TestPlace|null }[]|null, isCancelled: boolean,
 *   results: readonly TestResult[], points: readonly any[], durationMs: number
 * }} TestOutcome
 *   `problems` son los errores del programa, si no se pudo ejecutar. `points`, las partes que se midieron.
 */

/** Los datos con los que se piden unas pruebas a `clrs dap`. */
export function describeTestLaunch({ program, folder, unsaved, selection, measuresCoverage = false }) {
    return {
        program, cwd: folder, unsaved, tests: selection ?? undefined,
        console: "internalConsole",
        reports: measuresCoverage ? [...REPORTS, "coverage"] : REPORTS
    };
}

/** Traduce lo que cuenta `clrs dap` de unas pruebas, las ejecute la extensión o las depure VS Code. */
export class SdkTestReport {
    #onStart;
    #onResult;
    #trace = new SdkTrace();
    #files;
    #points = [];
    #results = [];
    #problems = null;
    #status = null;
    #startedAt = performance.now();

    /** @param {{ program: string, onStart: (test: any) => void, onResult: (result: TestResult) => void }} options */
    constructor({ program, onStart, onResult }) {
        // Si el programa tiene errores no se llega a saber cuáles son los demás, y todos están en el suyo.
        this.#files = [program];
        this.#onStart = onStart;
        this.#onResult = onResult;
    }

    hear(event, body) {
        switch (event) {
            case "clrs/started":
                this.#files = body.files;
                this.#trace.start(body);
                this.#points = (body.points ?? []).map(([kind, name, place]) => this.#readPoint(kind, name, place));
                break;
            case "clrs/testStarted":
                this.#onStart({ name: body.name, caseIndex: body.case?.index ?? null, caseName: body.case?.name ?? null });
                break;
            case "clrs/testFinished":
                this.#finish(body);
                break;
            case "clrs/notRun":
                this.#problems = body.problems.map(({ message, place }) => ({ message, location: this.#readPlace(place) }));
                break;
            case "clrs/finished":
                this.#status = body.status;
        }
    }

    /** @returns {TestOutcome} */
    end({ isCancelled }) {
        return {
            problems: this.#problems,
            // Si no llegó a decir cómo terminó, se detuvo a medias.
            isCancelled: isCancelled || this.#status === "cancelled" || this.#status == null,
            results: this.#results,
            points: this.#points,
            durationMs: performance.now() - this.#startedAt
        };
    }

    #finish(body) {
        const result = Object.freeze({
            ...this.#trace.describeTest(body),
            location: this.#readPlace(body.place),
            output: body.output,
            durationMs: body.duration,
            coverage: body.coverage?.flat() ?? null
        });

        this.#results.push(result);
        this.#onResult(result);
    }

    #readPlace(place) {
        if (place == null) { return null; }

        const [file, startLine, startColumn, endLine, endColumn] = place;

        return { sourcePath: this.#files[file], sourceName: this.#trace.nameOf(file), startLine, startColumn, endLine, endColumn };
    }

    /** Su identidad es su clase, su lugar y, en una función, su nombre: sirve para sumar lo que miden varios archivos. */
    #readPoint(kind, name, place) {
        const [file, startLine, startColumn, endLine, endColumn] = place;
        const location = { startLine, startColumn, endLine, endColumn };

        return { kind, name, location, sourcePath: this.#files[file], pointId: [kind, ...place.slice(1), name ?? ""].join(":") };
    }
}

/**
 * Ejecuta las pruebas de un archivo sin depurarlas.
 *
 * @param {import("../sdk/SdkLocator.js").Sdk} sdk
 * @param {TestRequest & {
 *   signal: AbortSignal, onStart: (test: any) => void, onResult: (result: TestResult) => void,
 *   connect?: (command: string, options: any) => DebugConnection
 * }} request
 * @returns {Promise<TestOutcome>}
 */
export async function runSdkTests(sdk, {
    signal, onStart, onResult, connect = (command, options) => new DebugConnection(command, options), ...request
}) {
    const report = new SdkTestReport({ program: request.program, onStart, onResult });
    const ending = Promise.withResolvers();
    const connection = connect(sdk.command, {
        folder: sdk.folder,
        // Lo que escribe cada prueba llega también con su resultado.
        onEvent: (event, body) => {
            if (event === "terminated") {
                ending.resolve();
            } else if (!signal.aborted) {
                // Lo que llega después de cancelar ya no interesa a nadie.
                report.hear(event, body);
            }
        },
        onClose: reason => ending.reject(ApplicationError.invalidRequest(describeEarlyEnd(reason)))
    });
    // Si no contesta, es que ya terminó.
    const cancel = () => { void connection.request("terminate").catch(() => {}); };

    try {
        await connection.request("initialize", { adapterID: "clrs", clientID: "clrs-kit" });
        await connection.request("launch", { ...describeTestLaunch(request), noDebug: true });
        if (signal.aborted) { return report.end({ isCancelled: true }); }
        signal.addEventListener("abort", cancel, { once: true });
        await connection.request("configurationDone");
        await ending.promise;

        return report.end({ isCancelled: signal.aborted });
    } finally {
        signal.removeEventListener("abort", cancel);
        // Quien falló antes ya lo contó.
        ending.promise.catch(() => {});
        connection.dispose();
    }
}
