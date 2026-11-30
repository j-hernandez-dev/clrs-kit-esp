import {
    CLRS_TEST_LIMITS,
    CLRSTestFailureKind,
    CLRSTestResultStatus,
    createCLRSTestResult
} from "../domain/index.js";
import { createCompletedCLRSTestResult } from "./CLRSTestCompletedResult.js";

export const CLRSTestProcessStatus = Object.freeze({
    COMPLETED: "completed",
    TIMED_OUT: "timed-out",
    OUTPUT_LIMIT: "output-limit",
    START_FAILED: "start-failed",
    CANCELLED: "cancelled"
});

/** Traduce los resultados de proceso a evidencia de dominio, sin APIs del editor. */
export function createCLRSTestResultFromProcess({ suite, testCase, status, ...evidence }) {
    const common = { suiteId: suite.id, caseId: testCase.id, ...evidence };

    switch (status) {
        case CLRSTestProcessStatus.CANCELLED:
            return createCLRSTestResult({
                ...common,
                status:
                    CLRSTestResultStatus.CANCELLED
            });

        case CLRSTestProcessStatus.TIMED_OUT:
            return createCLRSTestResult({
                ...common,
                status:
                    CLRSTestResultStatus.ERRORED,
                failure: {
                    kind: CLRSTestFailureKind.TIMEOUT,
                    code: "CLRS_TEST_CASE_TIMEOUT",
                    message:
                        "La prueba excedió el tiempo máximo de ejecución."
                }
            });

        case CLRSTestProcessStatus.OUTPUT_LIMIT:
            return createCLRSTestResult({
                ...common,
                status:
                    CLRSTestResultStatus.ERRORED,
                failure: {
                    kind:
                        CLRSTestFailureKind
                            .OUTPUT_LIMIT,
                    code: "CLRS_TEST_OUTPUT_LIMIT",
                    message:
                        "La prueba produjo más salida de la permitida."
                }
            });

        case CLRSTestProcessStatus.START_FAILED:
            return createCLRSTestResult({
                ...common,
                status:
                    CLRSTestResultStatus.ERRORED,
                failure: {
                    kind:
                        CLRSTestFailureKind
                            .START_FAILURE,
                    code: "CLRS_TEST_PROCESS_START_FAILED",
                    message:
                        "No fue posible iniciar el programa para esta prueba."
                }
            });

        default:
            return createCompletedCLRSTestResult({
                suite,
                testCase,
                ...common
            });
    }
}

/** La terminal DAP conserva su propio espacio de estados y no publica cobertura por sí sola. */
export function createCLRSTestResultFromDebug({ outcome, suite, testCase, seed, durationMs }) {
    const common = { suite, testCase, seed, durationMs };
    if (outcome.kind === "cancelled") {
        return createCLRSTestResultFromProcess({ ...common, status: CLRSTestProcessStatus.CANCELLED });
    }
    if (outcome.kind === "error") {
        return createCLRSTestResult({
            suiteId: suite.id,
            caseId: testCase.id,
            durationMs,
            seed,
            status: CLRSTestResultStatus.ERRORED,
            failure: {
                kind: CLRSTestFailureKind.START_FAILURE,
                code: "CLRS_TEST_DEBUG_SESSION_FAILED",
                message: outcome.message
            }
        });
    }

    const event = outcome.event;
    const cancelled = event.status === "cancelled";
    const outputLimit = !cancelled && event.outputTruncated === true;
    const status = cancelled ? CLRSTestProcessStatus.CANCELLED :
        outputLimit ? CLRSTestProcessStatus.OUTPUT_LIMIT : CLRSTestProcessStatus.COMPLETED;

    return createCLRSTestResultFromProcess({
        ...common,
        status,
        stdout: outputLimit ? event.stdout.slice(0, CLRS_TEST_LIMITS.maximumCapturedOutputCharacters) : event.stdout,
        stderr: event.stderr,
        exitCode: cancelled || outputLimit
            ? event.exitCode
            : event.status === "correct" ? event.exitCode ?? 0 : event.exitCode || 1,
        signal: event.signal
    });
}
