import { normalizeExecutionCoverageEvent } from "../../runtime/ExecutionCoverageEvent.js";
import { decodeExecutionTraceLine } from "../../runtime/ExecutionTraceProtocol.js";

/** La evidencia es observada en el hijo y el catálogo se valida en el ejecutor. */
export function collectCLRSTestTraceEvidence(source, limits) {
    let truncated = source.length >
        limits.maximumTraceCharacters;

    if (truncated) {
        source = source.slice(
            0,
            limits.maximumTraceCharacters
        );
    }

    const events = [];
    let started = false;
    let complete = false;

    for (const line of source.split("\n")) {
        if (line.trim() === "") {
            continue;
        }

        let event;

        try {
            event = decodeExecutionTraceLine(line);
        } catch {
            truncated = true;
            continue;
        }

        if (event?.type === "start") {
            started = true;
            continue;
        }

        if (event?.type === "end") {
            complete = true;
            continue;
        }

        if (event?.type === "coverage-truncated") {
            truncated = true;
            continue;
        }

        if (event?.type !== "coverage") {
            continue;
        }

        const normalized =
            normalizeExecutionCoverageEvent(
                event
            );

        if (normalized == null) {
            truncated = true;
            continue;
        }

        if (
            events.length >=
                limits.maximumCoverageEvents
        ) {
            truncated = true;
            continue;
        }

        events.push(normalized);
    }

    return started
        ? Object.freeze({
            events: Object.freeze(events),
            complete,
            truncated
        })
        : null;
}
