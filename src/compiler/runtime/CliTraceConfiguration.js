import {
    appendFileSync,
    existsSync,
    readFileSync
} from "node:fs";
import { decodeExecutionTraceLine, encodeExecutionTraceLine } from "../../runtime/ExecutionTraceProtocol.js";

export function configureRuntimeTrace(
    args,
    environment = {}
) {
    const sourceArgs = [];
    let traceFile = null;
    let controlFile = null;

    for (let index = 0; index < args.length; index += 1) {
        if (
            args[index] === "--trace-file" &&
            typeof args[index + 1] === "string"
        ) {
            traceFile = args[index + 1];
            index += 1;
            continue;
        }

        if (
            args[index] === "--control-file" &&
            typeof args[index + 1] === "string"
        ) {
            controlFile = args[index + 1];
            index += 1;
            continue;
        }

        sourceArgs.push(args[index]);
    }

    if (traceFile) {
        environment.CLRS_TRACE_FILE =
            traceFile;
    }

    if (controlFile) {
        environment.CLRS_CONTROL_FILE =
            controlFile;
    }

    return {
        sourceArgs,
        traceFile,
        controlFile
    };
}

export function completeRuntimeTrace(
    traceFile,
    status,
    fileSystem = {
        appendFileSync,
        existsSync,
        readFileSync
    }
) {
    if (!traceFile) {
        return false;
    }

    let hasStart = false;
    let hasEnd = false;

    try {
        if (fileSystem.existsSync(traceFile)) {
            const lines = String(
                fileSystem.readFileSync(
                    traceFile,
                    "utf8"
                )
            ).trim().split("\n");

            for (const line of lines) {
                if (line.trim() === "") {
                    continue;
                }

                const event = decodeExecutionTraceLine(line);

                hasStart ||= event.type === "start";
                hasEnd ||= event.type === "end";
            }
        }
    } catch {
        return false;
    }

    if (hasEnd) {
        return false;
    }

    const events = [];

    if (!hasStart) {
        events.push({ type: "start" });
    }

    events.push({
        type: "end",
        status: status === "correct"
            ? "correct"
            : "error"
    });

    try {
        fileSystem.appendFileSync(
            traceFile,
            events.map(encodeExecutionTraceLine).join(""),
            "utf8"
        );
        return true;
    } catch {
        return false;
    }
}
