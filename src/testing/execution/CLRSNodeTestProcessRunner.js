import {
    spawn
} from "node:child_process";
import {
    readFile,
    writeFile
} from "node:fs/promises";
import path from "node:path";
import { createTemporaryRunFiles } from "../../infrastructure/process/TemporaryRunFiles.js";
import { createTestProcessEnvironment } from "../../infrastructure/process/ProcessEnvironment.js";
import { captureProcessStream, spawnProcess, terminateProcess } from "../../infrastructure/process/NodeProcessLifecycle.js";

import {
    CLRS_TEST_LIMITS
} from "../domain/index.js";
import {
    CLRSTestExecutionError
} from "./CLRSTestExecutionError.js";
import { collectCLRSTestTraceEvidence } from "./CLRSTestTraceEvidence.js";
import { CLRSTestProcessStatus } from "./CLRSTestProcessResult.js";

export { CLRSTestProcessStatus } from "./CLRSTestProcessResult.js";

export const CLRS_TEST_PROCESS_LIMITS =
    Object.freeze({
        maximumProgramCharacters: 4_194_304,
        maximumInputCharacters:
            CLRS_TEST_LIMITS.maximumInputCharacters,
        maximumOutputCharacters: 65_536,
        maximumErrorCharacters: 16_384,
        maximumCoverageEvents: 10_000,
        maximumTraceCharacters: 8_388_608
    });

const RUNNER_FILE_NAME = "runner.mjs";
const PROGRAM_FILE_NAME = "program.mjs";
const TRACE_FILE_NAME = "coverage.jsonl";
const DETERMINISTIC_BOOTSTRAP = String.raw`
const rawSeed = Number.parseInt(
    process.env.CLRS_TEST_SEED ?? "0",
    10
);
let randomState = Number.isFinite(rawSeed)
    ? rawSeed >>> 0
    : 0;

Math.random = () => {
    randomState = (randomState + 0x6D2B79F5) >>> 0;
    let value = randomState;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

await import("./program.mjs");
`;

/**
 * Ejecuta un único caso en un proceso y directorio temporales. No usa shell,
 * limita la salida, filtra el entorno y fija Math.random mediante una semilla.
 * No constituye una sandbox de seguridad para código no confiable.
 */
export class CLRSNodeTestProcessRunner {

    constructor(options = {}) {
        this.spawn = options.spawn ?? spawn;
        this.writeFile = options.writeFile ?? writeFile;
        this.readFile = options.readFile ?? readFile;
        this.createRunFiles = options.createRunFiles ?? (() => createTemporaryRunFiles({
            mkdtemp: options.mkdtemp, remove: options.remove, tmpdir: options.tmpdir,
            path: options.path, prefix: options.temporaryPrefix ?? "clrs-tests-"
        }));
        this.command = options.command ?? "node";
        this.now = options.now ?? Date.now;
        this.environment = options.environment ?? process.env;
        this.limits = Object.freeze({
            ...CLRS_TEST_PROCESS_LIMITS,
            ...(options.limits ?? {})
        });
    }

    async run(request = {}) {
        const normalized = normalizeRequest(
            request,
            this.limits
        );

        if (normalized.signal?.aborted === true) {
            return cancelledResult(normalized.seed);
        }

        const files = await this.createRunFiles();
        try {
            if (normalized.signal?.aborted) { return cancelledResult(normalized.seed); }
            const runnerPath = files.file(RUNNER_FILE_NAME);
            await this.writeFile(files.file(PROGRAM_FILE_NAME), normalized.programCode, "utf8");
            await this.writeFile(runnerPath, DETERMINISTIC_BOOTSTRAP, "utf8");
            if (normalized.signal?.aborted) { return cancelledResult(normalized.seed); }

            return await this.#runProcess({
                ...normalized,
                directory: files.directory,
                runnerPath,
                tracePath: files.file(TRACE_FILE_NAME)
            });
        } finally {
            await files.dispose();
        }
    }

    #runProcess(request) {
        return new Promise(resolve => {
            const startedAt = this.now();
            let child;

            try {
                child = spawnProcess(
                    this.spawn,
                    request.nodeExecutable ?? this.command,
                    [request.runnerPath],
                    {
                        cwd: request.directory,
                        env: createTestProcessEnvironment(this.environment, request),
                        stdio: ["pipe", "pipe", "pipe"],
                        windowsHide: true,
                        // Aísla también los probes hijos del programa GUI para poder cancelarlos.
                        detached: request.gui === true && process.platform !== "win32"
                    }
                );
            } catch (error) {
                resolve(startFailure(
                    error,
                    startedAt,
                    this.now,
                    request.seed
                ));
                return;
            }

            let outcome = null;
            let settled = false;
            let timer = null;
            const stopChild = () => terminateProcess(child, {
                signal: "SIGKILL", grouped: request.gui, treeOnWindows: request.gui,
                environment: this.environment
            });
            const onAbort = () => {
                if (outcome == null) {
                    outcome =
                        CLRSTestProcessStatus.CANCELLED;
                    stopChild();
                }
            };
            const finish = async result => {
                if (settled) {
                    return;
                }

                settled = true;
                if (timer != null) {
                    clearTimeout(timer);
                }
                request.signal?.removeEventListener(
                    "abort",
                    onAbort
                );

                const coverage =
                    await readCoverageEvidence({
                        tracePath:
                            request.tracePath,
                        readFile: this.readFile,
                        limits: this.limits
                    });

                resolve(Object.freeze({
                    ...result,
                    stdout: stdout.text,
                    stderr: stderr.text,
                    elapsedMs: elapsed(
                        startedAt,
                        this.now
                    ),
                    seed: request.seed,
                    coverage
                }));
            };
            const limitOutput = () => {
                if (outcome == null) {
                    outcome =
                        CLRSTestProcessStatus
                            .OUTPUT_LIMIT;
                    stopChild();
                }
            };

            const stdout = captureProcessStream(child.stdout, {
                maximum: this.limits.maximumOutputCharacters,
                onLimit: limitOutput
            });
            const stderr = captureProcessStream(child.stderr, { maximum: this.limits.maximumErrorCharacters });
            child.once("error", error => {
                finish({
                    status:
                        CLRSTestProcessStatus
                            .START_FAILED,
                    exitCode: null,
                    signal: null,
                    technicalMessage:
                        technicalMessage(error)
                });
            });
            child.once("close", (exitCode, signal) => {
                finish({
                    status: outcome ??
                        CLRSTestProcessStatus.COMPLETED,
                    exitCode:
                        normalizeExitCode(exitCode),
                    signal:
                        normalizeSignal(signal),
                    technicalMessage: null
                });
            });

            timer = setTimeout(() => {
                if (outcome == null) {
                    outcome =
                        CLRSTestProcessStatus.TIMED_OUT;
                    stopChild();
                }
            }, request.timeoutMs);
            request.signal?.addEventListener("abort", onAbort, { once: true });
            if (request.signal?.aborted === true) { onAbort(); }

            child.stdin?.on?.("error", () => {
                // El proceso puede cerrar antes de consumir toda la entrada.
            });
            child.stdin?.end(request.stdin, "utf8");
        });
    }
}

function normalizeRequest(value, limits) {
    if (
        !isRecord(value) ||
        Object.keys(value).some(key => ![
            "programCode",
            "stdin",
            "timeoutMs",
            "seed",
            "signal",
            "nodeExecutable",
            "gui"
        ].includes(key))
    ) {
        invalid(
            "CLRS_TEST_PROCESS_REQUEST_INVALID",
            "request"
        );
    }

    const programCode = requireText(
        value.programCode,
        limits.maximumProgramCharacters,
        "CLRS_TEST_PROCESS_PROGRAM_INVALID",
        "programCode"
    );
    const stdin = requireText(
        value.stdin,
        limits.maximumInputCharacters,
        "CLRS_TEST_PROCESS_INPUT_INVALID",
        "stdin",
        true
    );

    if (
        !Number.isSafeInteger(value.timeoutMs) ||
        value.timeoutMs <
            CLRS_TEST_LIMITS.minimumTimeoutMs ||
        value.timeoutMs >
            CLRS_TEST_LIMITS.maximumTimeoutMs
    ) {
        invalid(
            "CLRS_TEST_PROCESS_TIMEOUT_INVALID",
            "timeoutMs"
        );
    }

    const seed = value.seed ?? 0;

    if (
        !Number.isSafeInteger(seed) ||
        seed < 0 ||
        seed > CLRS_TEST_LIMITS.maximumSeed
    ) {
        invalid(
            "CLRS_TEST_PROCESS_SEED_INVALID",
            "seed"
        );
    }

    const signal = value.signal ?? null;
    if (value.gui != null && typeof value.gui !== "boolean") { invalid("CLRS_TEST_PROCESS_REQUEST_INVALID", "gui"); }
    if (value.nodeExecutable != null && (typeof value.nodeExecutable !== "string"
        || !path.isAbsolute(value.nodeExecutable) || value.nodeExecutable.includes("\u0000"))) {
        invalid("CLRS_TEST_PROCESS_REQUEST_INVALID", "nodeExecutable");
    }

    if (
        signal != null &&
        (
            typeof signal.aborted !== "boolean" ||
            typeof signal.addEventListener !== "function" ||
            typeof signal.removeEventListener !== "function"
        )
    ) {
        invalid(
            "CLRS_TEST_PROCESS_SIGNAL_INVALID",
            "signal"
        );
    }

    return Object.freeze({
        programCode,
        stdin,
        timeoutMs: value.timeoutMs,
        seed,
        signal,
        ...(value.nodeExecutable ? { nodeExecutable: value.nodeExecutable } : {}),
        ...(value.gui === true ? { gui: true } : {})
    });
}

function requireText(
    value,
    maximum,
    code,
    field,
    allowEmpty = false
) {
    if (
        typeof value !== "string" ||
        (!allowEmpty && value.length === 0) ||
        value.length > maximum ||
        value.includes("\u0000")
    ) {
        invalid(code, field);
    }

    return value;
}

async function readCoverageEvidence({
    tracePath,
    readFile: read,
    limits
}) {
    let source;

    try {
        source = String(
            await read(tracePath, "utf8")
        );
    } catch {
        return null;
    }

    return collectCLRSTestTraceEvidence(source, limits);
}

function cancelledResult(seed) {
    return Object.freeze({
        status: CLRSTestProcessStatus.CANCELLED,
        exitCode: null,
        signal: null,
        stdout: "",
        stderr: "",
        elapsedMs: 0,
        seed,
        technicalMessage: null,
        coverage: null
    });
}

function startFailure(
    error,
    startedAt,
    now,
    seed
) {
    return Object.freeze({
        status: CLRSTestProcessStatus.START_FAILED,
        exitCode: null,
        signal: null,
        stdout: "",
        stderr: "",
        elapsedMs: elapsed(startedAt, now),
        seed,
        technicalMessage: technicalMessage(error),
        coverage: null
    });
}

function elapsed(startedAt, now) {
    const duration = Number(now()) - Number(startedAt);

    return Number.isFinite(duration) && duration >= 0
        ? Math.floor(duration)
        : 0;
}

function normalizeExitCode(value) {
    return Number.isInteger(value) ? value : null;
}

function normalizeSignal(value) {
    return typeof value === "string" ? value : null;
}

function technicalMessage(error) {
    return error instanceof Error
        ? error.message
        : String(error);
}

function isRecord(value) {
    return value != null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        (
            Object.getPrototypeOf(value) ===
                Object.prototype ||
            Object.getPrototypeOf(value) === null
        );
}

function invalid(code, field) {
    throw CLRSTestExecutionError
        .invalidRequest(code, field);
}
