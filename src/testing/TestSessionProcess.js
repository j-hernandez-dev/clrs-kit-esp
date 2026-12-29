import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";

import { captureProcessStream, spawnProcess, terminateProcess } from "../infrastructure/process/NodeProcessLifecycle.js";
import { createTestProcessEnvironment } from "../infrastructure/process/ProcessEnvironment.js";
import { createTemporaryRunFiles, RunFilesPrefix } from "../infrastructure/process/TemporaryRunFiles.js";
import { createValueRules } from "../language/ValueRules.js";
import { buildProcessExit } from "../runtime/ProcessExitSource.js";
import { runTestSession } from "../runtime/testing/TestSession.js";
import { createTestStepRecorder } from "../runtime/testing/TestStepRecorder.js";
import { createTestingValues } from "../runtime/testing/TestingValues.js";

/** Cómo terminó el proceso; los resultados de las pruebas llegan antes, uno por uno. */
export const TestSessionStatus = Object.freeze({
    COMPLETED: "completed",
    TIMED_OUT: "timed-out",
    CANCELLED: "cancelled",
    START_FAILED: "start-failed"
});

export const TEST_SESSION_LIMITS = Object.freeze({
    // Lo que puede tardar cada paso: cargar el programa, pedir los casos o ejecutar uno.
    stepMs: 5000,
    // Abrir Node o GTK con el equipo ocupado tarda más, y no es culpa del programa.
    startMs: 30000,
    maximumErrorCharacters: 16384
});

const SEED = 0;
const MESSAGE_DESCRIPTOR = 3;
// Sus avisos anuncian código del usuario: sólo esos pasos tienen el límite corto.
const USER_STEPS = new Set(["load", "cases", "run"]);

const RUNNER_SOURCE = `import { readFileSync, writeSync } from "node:fs";
import { loadTestProgram } from "./program.mjs";

const pause = new Int32Array(new SharedArrayBuffer(4));

// Escribe antes de continuar: después puede venir un ciclo que no termina.
function send(message) {
    const bytes = Buffer.from(JSON.stringify(message) + "\\n");

    for (let offset = 0; offset < bytes.length;) {
        try {
            offset += writeSync(${MESSAGE_DESCRIPTOR}, bytes, offset);
        } catch (error) {
            if (error.code !== "EAGAIN") { throw error; }
            Atomics.wait(pause, 0, 0, 5);
        }
    }
}

const plan = JSON.parse(readFileSync(new URL("./plan.json", import.meta.url), "utf8"));
const recorder = plan.steps == null ? null : (${createTestStepRecorder.toString()})();

await (${runTestSession.toString()})({
    loadProgram: runTest => loadTestProgram(runTest, recorder?.record),
    values: (${createTestingValues.toString()})((${createValueRules.toString()})()),
    plan,
    recorder,
    send,
    now: () => performance.now()
});
await exitProcess(0);

${buildProcessExit("exitProcess")}`;

/**
 * Abre un proceso con el programa y sus pruebas, y entrega sus avisos en
 * cuanto llegan. Lo detiene si un paso no termina a tiempo.
 *
 * Usa un entorno reducido y una carpeta temporal propia, sin intérprete de
 * comandos. No es un aislamiento de seguridad para código que no es de confianza.
 */
export class TestSessionProcess {

    constructor(options = {}) {
        this.spawn = options.spawn ?? spawn;
        this.command = options.command ?? "node";
        this.environment = options.environment ?? process.env;
        this.createRunFiles = options.createRunFiles ?? (() => createTemporaryRunFiles({ prefix: RunFilesPrefix.TESTS }));
        this.limits = Object.freeze({ ...TEST_SESSION_LIMITS, ...options.limits });
    }

    /**
     * @param {{
     *   programCode: string, plan: object, onMessage: (message: any) => void,
     *   workingDirectory?: string|null, signal?: AbortSignal|null, gui?: boolean, nodeExecutable?: string,
     *   debug?: { tracePath: string, controlPath: string }|null
     * }} request
     * `workingDirectory`: de dónde parten las rutas relativas que lee el programa.
     * `debug`: los canales del depurador. Con ellos no hay límite de tiempo, porque
     * una pausa dura lo que quiera quien depura.
     * @returns {Promise<{ status: string, errorOutput: string, limitMs?: number }>}
     * `limitMs` es lo que se esperó, si se agotó el tiempo.
     */
    async run(request) {
        if (request.signal?.aborted) {
            return { status: TestSessionStatus.CANCELLED, errorOutput: "" };
        }

        const files = await this.createRunFiles();

        try {
            await Promise.all([
                writeFile(files.file("program.mjs"), request.programCode, "utf8"),
                writeFile(files.file("plan.json"), JSON.stringify(request.plan), "utf8"),
                writeFile(files.file("runner.mjs"), RUNNER_SOURCE, "utf8")
            ]);

            return await this.#execute(request, files);
        } finally {
            await files.dispose();
        }
    }

    #execute({ workingDirectory, signal = null, gui = false, nodeExecutable, debug = null, onMessage }, files) {
        return new Promise((resolve, reject) => {
            let child;

            try {
                child = spawnProcess(this.spawn, nodeExecutable ?? this.command, [files.file("runner.mjs")], {
                    cwd: workingDirectory ?? files.directory,
                    env: createTestProcessEnvironment(this.environment, { seed: SEED, gui, ...debug }),
                    stdio: ["ignore", "ignore", "pipe", "pipe"],
                    windowsHide: true,
                    // Para poder detener también lo que abra GTK.
                    detached: gui && process.platform !== "win32"
                });
            } catch (error) {
                resolve({ status: TestSessionStatus.START_FAILED, errorOutput: String(error?.message ?? error) });
                return;
            }

            let status = TestSessionStatus.COMPLETED;
            let failure = null;
            let timer = null;
            let limitMs = 0;
            const stop = reason => {
                if (status === TestSessionStatus.COMPLETED) {
                    status = reason;
                    terminateProcess(child, {
                        signal: "SIGKILL", grouped: gui, treeOnWindows: gui, environment: this.environment
                    });
                }
            };
            const wait = milliseconds => {
                clearTimeout(timer);
                if (debug != null) { return; }
                limitMs = milliseconds;
                timer = setTimeout(() => stop(TestSessionStatus.TIMED_OUT), milliseconds);
            };
            const cancel = () => stop(TestSessionStatus.CANCELLED);
            const errors = captureProcessStream(child.stderr, { maximum: this.limits.maximumErrorCharacters });

            readLines(child.stdio?.[MESSAGE_DESCRIPTOR], line => {
                try {
                    const message = JSON.parse(line);

                    // Unos pasos a medias no dicen que la prueba avance: su plazo sigue corriendo.
                    if (message.type !== "steps") {
                        // Cargar un programa gráfico incluye preparar GTK.
                        wait(USER_STEPS.has(message.type) && !(gui && message.type === "load")
                            ? this.limits.stepMs
                            : this.limits.startMs);
                    }
                    onMessage(message);
                } catch (error) {
                    failure ??= error;
                    stop(TestSessionStatus.CANCELLED);
                }
            });
            child.once("error", error => {
                clearTimeout(timer);
                signal?.removeEventListener("abort", cancel);
                resolve({ status: TestSessionStatus.START_FAILED, errorOutput: String(error?.message ?? error) });
            });
            // Espera también a que se lean todos los avisos.
            child.once("close", () => {
                clearTimeout(timer);
                signal?.removeEventListener("abort", cancel);
                if (failure == null) {
                    resolve({ status, errorOutput: errors.text, limitMs });
                } else {
                    reject(failure);
                }
            });
            signal?.addEventListener("abort", cancel, { once: true });
            wait(this.limits.startMs);
            if (signal?.aborted) { cancel(); }
        });
    }
}

function readLines(stream, onLine) {
    let pending = "";

    stream?.setEncoding("utf8");
    stream?.on("data", chunk => {
        const lines = (pending + chunk).split("\n");

        pending = lines.pop();
        lines.forEach(onLine);
    });
}
