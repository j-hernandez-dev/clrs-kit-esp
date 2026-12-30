import {
    closeSync,
    existsSync,
    fstatSync,
    openSync,
    readSync,
    unlinkSync
} from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { decodeExecutionTraceLine } from "../../../src/api/host/execution.js";

/** Sigue la traza que escribe otro proceso. Cada vez lee sólo lo que se añadió. */
export class ExecutionTraceFileSession {

    constructor(options) {
        this.tracePath = options.tracePath;
        this.onEvent = options.onEvent;
        this.onFinish =
            options.onFinish ?? (() => {});
        this.logger =
            options.logger ?? console;
        this.intervalMs =
            options.intervalMs ?? 40;
        this.fileSystem =
            options.fileSystem ?? {
                existsSync,
                readFrom,
                unlinkSync
            };
        this.setInterval =
            options.setInterval ??
            globalThis.setInterval;
        this.clearInterval =
            options.clearInterval ??
            globalThis.clearInterval;
        this.setTimeout =
            options.setTimeout ??
            globalThis.setTimeout;
        this.offset = 0;
        this.buffer = "";
        // Lo leído puede terminar a la mitad de una letra acentuada.
        this.decoder = new StringDecoder("utf8");
        this.timer = null;
        this.disposed = false;
    }

    start() {
        this.removeTraceFile();
        this.timer = this.setInterval(
            () => this.poll(),
            this.intervalMs
        );

        return this;
    }

    poll() {
        if (
            this.disposed ||
            !this.fileSystem
                .existsSync(this.tracePath)
        ) {
            return;
        }

        try {
            const bytes = this.fileSystem.readFrom(
                this.tracePath,
                this.offset
            );

            this.offset += bytes.length;
            this.buffer += this.decoder.write(bytes);
            this.consumeLines();
        } catch (error) {
            this.logger.error?.(
                "Error reading CLRS execution trace:",
                error
            );
        }
    }

    consumeLines() {
        let newlineIndex =
            this.buffer.indexOf("\n");

        while (newlineIndex >= 0) {
            const line = this.buffer
                .slice(0, newlineIndex)
                .trim();

            this.buffer = this.buffer
                .slice(newlineIndex + 1);

            if (line !== "") {
                this.consumeLine(line);
            }

            if (this.disposed) {
                return;
            }

            newlineIndex =
                this.buffer.indexOf("\n");
        }
    }

    consumeLine(line) {
        try {
            const event = decodeExecutionTraceLine(line);

            this.onEvent(event);

            if (event.type === "end") {
                this.dispose({
                    cleanupDelayMs: 1000
                });
            }
        } catch (error) {
            this.logger.error?.(
                "Invalid CLRS execution trace event:",
                error
            );
        }
    }

    dispose(options = {}) {
        if (this.disposed) {
            return;
        }

        this.disposed = true;

        if (this.timer != null) {
            this.clearInterval(this.timer);
            this.timer = null;
        }

        if (
            (options.cleanupDelayMs ?? 0) > 0
        ) {
            this.setTimeout(
                () => this.removeTraceFile(),
                options.cleanupDelayMs
            );
        } else {
            this.removeTraceFile();
        }
        this.onFinish();
    }

    removeTraceFile() {
        try {
            if (
                this.fileSystem.existsSync(
                    this.tracePath
                )
            ) {
                this.fileSystem.unlinkSync(
                    this.tracePath
                );
            }
        } catch (error) {
            this.logger.error?.(
                "Error removing CLRS execution trace:",
                error
            );
        }
    }
}

/** @returns {Buffer} los bytes del archivo a partir de esa posición */
function readFrom(filePath, position) {
    const descriptor = openSync(filePath, "r");

    try {
        const bytes = Buffer.allocUnsafe(Math.max(0, fstatSync(descriptor).size - position));
        let length = 0;

        while (length < bytes.length) {
            const count = readSync(descriptor, bytes, length, bytes.length - length, position + length);

            if (count === 0) { break; }
            length += count;
        }

        return bytes.subarray(0, length);
    } finally {
        closeSync(descriptor);
    }
}
