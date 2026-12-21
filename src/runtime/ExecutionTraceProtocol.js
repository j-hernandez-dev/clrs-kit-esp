export const ExecutionTraceStatus =
    Object.freeze({
        RUNNING: "running",
        CORRECT: "correct",
        ERROR: "error",
        CANCELLED: "cancelled"
    });

const MAX_SOURCE_NAME_LENGTH = 4096;

export function normalizeLocation(location) {
    const startLine =
        positiveInteger(
            location?.startLine
        );

    if (startLine == null) {
        return null;
    }

    const startColumn =
        positiveInteger(
            location?.startColumn
        ) ?? 1;
    const endLine =
        positiveInteger(
            location?.endLine
        ) ?? startLine;
    const endColumn =
        positiveInteger(
            location?.endColumn
        ) ?? startColumn;

    const sourceIndex = location?.sourceIndex;

    return {
        startLine,
        startColumn,
        endLine: Math.max(
            startLine,
            endLine
        ),
        endColumn:
            endLine < startLine
                ? startColumn
                : endColumn,
        // Archivo incluido de un programa enlazado; el principal no lo indica.
        ...(Number.isInteger(sourceIndex) && sourceIndex >= 0
            ? { sourceIndex }
            : {})
    };
}

/**
 * Nombres de los archivos de un programa enlazado, en el orden de
 * `sourceIndex`. Son relativos al archivo principal.
 */
export function normalizeSourceNames(value) {
    return Array.isArray(value) &&
        value.every(name =>
            typeof name === "string" &&
            name.length > 0 &&
            name.length <= MAX_SOURCE_NAME_LENGTH
        )
        ? Object.freeze([...value])
        : null;
}

export function normalizeStatus(status) {
    switch (status) {
        case ExecutionTraceStatus.CORRECT:
            return ExecutionTraceStatus.CORRECT;
        case ExecutionTraceStatus.CANCELLED:
            return ExecutionTraceStatus.CANCELLED;
        default:
            return ExecutionTraceStatus.ERROR;
    }
}

export function normalizeStopReason(reason) {
    switch (reason) {
        case "entry":
        case "pause":
        case "step":
        case "breakpoint":
            return reason;
        default:
            return "pause";
    }
}

export function normalizeBreakpointIds(value) {
    return [...new Set(
        (Array.isArray(value)
            ? value
            : [])
            .filter(identifier =>
                Number.isInteger(identifier) &&
                identifier > 0
            )
    )];
}

export function normalizeOutputCategory(value) {
    switch (value) {
        case "stdout":
        case "stderr":
        case "important":
            return value;
        default:
            return "console";
    }
}

function positiveInteger(value) {
    return Number.isInteger(value) && value > 0
        ? value
        : null;
}

/** El archivo lateral sólo contiene objetos JSON, uno por línea. */
export function decodeExecutionTraceLine(line) {
    const event = JSON.parse(line);
    if (event == null || typeof event !== "object" || Array.isArray(event)) {
        throw new TypeError("El evento de traza CLRS debe ser un objeto.");
    }
    return event;
}

export function encodeExecutionTraceLine(event) {
    return JSON.stringify(event) + "\n";
}

/** El programa puede cerrar antes de que su corredor publique el resultado. */
export function isFinalExecutionTraceEvent(event) {
    return event.type === "test-result" ||
        (event.type === "end" && event.awaitProcess !== true);
}

export function normalizeExecutionTestResult(event) {
    if (
        typeof event.stdout !== "string" ||
        typeof event.stderr !== "string" ||
        !["correct", "error", "cancelled"].includes(event.status) ||
        (event.exitCode != null && !Number.isInteger(event.exitCode)) ||
        (event.signal != null && typeof event.signal !== "string")
    ) {
        return null;
    }

    return {
        status: event.status,
        stdout: event.stdout,
        stderr: event.stderr,
        exitCode: event.exitCode ?? null,
        signal: event.signal ?? null,
        outputTruncated: event.outputTruncated === true
    };
}
