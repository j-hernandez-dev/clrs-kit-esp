import path from "node:path";
import { createTemporaryRunFilesSync, RunFilesPrefix } from "../../src/api/host/execution.js";
import { ExecutionControlFileSession } from "./ExecutionControlFileSession.js";
import { ExecutionTraceFileSession } from "./ExecutionTraceFileSession.js";

const CLEANUP_DELAY_MS = 1000;

/** Posee los canales y la terminal de cada ejecución; no decide cómo lanzarla. */
export class VSCodeExecutionSessions {
    constructor(options = {}) {
        this.traceService = options.executionTraceService ?? null;
        this.createReader = options.traceSessionFactory ?? (request => new ExecutionTraceFileSession(request));
        this.createControl = options.controlSessionFactory ?? (request => new ExecutionControlFileSession(request));
        this.createRunFiles = options.createRunFiles ??
            (() => createTemporaryRunFilesSync({ prefix: RunFilesPrefix.TERMINAL }));
        this.defer = options.setTimeout ?? setTimeout;
        this.logger = options.logger ?? console;
        this.running = new Set();
        // Terminadas, a la espera de retirar su carpeta.
        this.finished = new Set();
        this.byTerminal = new Map();
        this.interactive = null;
        this.lastInteractiveTerminal = null;
    }

    start(sourcePath, options) {
        const debug = options.debug === true;
        if (!debug) {
            const previous = this.lastInteractiveTerminal;
            const wasActive = previous != null && this.interactive?.terminal === previous;
            this.close(this.interactive);
            if (!wasActive) { previous?.dispose?.(); }
        }

        const files = this.createRunFiles();
        const record = {
            files, traceId: null, controlSession: null, reader: null, terminal: null,
            closed: false, argumentList: [], sourcePath, debug
        };
        this.running.add(record);
        if (!debug) { this.interactive = record; }

        try {
            // Los identificadores son del Host, no datos del archivo JSONL ni parte del snapshot.
            const binding = debug ? Object.freeze({ owner: options.debugOwner ?? null }) : null;
            const trace = this.traceService?.start({
                sourcePath, documentVersion: options.documentVersion, debug
            }, binding);
            if (trace == null) { return record; }

            record.traceId = trace.traceId;
            const tracePath = files.file("trace.jsonl");
            record.argumentList.push("--trace-file", tracePath);
            if (debug) {
                const controlPath = files.file("control.json");
                record.argumentList.push("--control-file", controlPath);
                record.controlSession = this.createControl({
                    controlPath,
                    logger: this.logger,
                    onTerminateTimeout: () => this.forceStop(record)
                });
                record.controlSession.start({
                    breakpoints: options.breakpoints,
                    stopOnEntry: options.stopOnEntry
                });
            }

            record.reader = this.createReader({
                tracePath,
                logger: this.logger,
                onEvent: event => this.traceService.accept(record.traceId, event),
                onFinish: () => this.finish(record, { delay: CLEANUP_DELAY_MS })
            });
            record.reader.start();
            return record;
        } catch (error) {
            this.finish(record, { cancel: true });
            throw error;
        }
    }

    attachTerminal(record, terminal) {
        record.terminal = terminal;
        this.byTerminal.set(terminal, record);
        if (!record.debug) { this.lastInteractiveTerminal = terminal; }
    }

    snapshot(record) {
        return record.traceId == null ? null : this.traceService?.getSnapshot?.(record.traceId) ?? null;
    }

    stopInteractive(sourcePath) {
        if (sourcePath != null && !sameSource(this.interactive?.sourcePath, sourcePath)) { return false; }
        return this.forceStop(this.interactive);
    }

    terminalClosed(terminal) {
        if (this.lastInteractiveTerminal === terminal) { this.lastInteractiveTerminal = null; }
        const record = this.byTerminal.get(terminal);
        if (!record) { return; }

        // Lee el último cierre antes de cancelar una traza que quedó abierta.
        record.reader?.poll?.();
        this.finish(record, { cancel: true });
    }

    forceStop(record) {
        if (!record || record.closed) { return false; }
        this.interrupt(record.terminal);
        return this.finish(record, { cancel: true, delay: CLEANUP_DELAY_MS, closeTerminal: true });
    }

    close(record) {
        if (!record || record.closed) { return false; }
        if (record.controlSession && record.terminal) {
            // El programa leerá esta orden en su carpeta.
            record.awaitsOrder = true;
            record.controlSession.terminate();
        }
        else { this.interrupt(record.terminal); }

        return this.finish(record, {
            cancel: true,
            delay: record.terminal ? CLEANUP_DELAY_MS : 0,
            closeTerminal: true
        });
    }

    interrupt(terminal) {
        try {
            terminal?.sendText?.("\u0003", false);
        } catch (error) {
            this.logger.error?.("Error interrupting the CLRS terminal process:", error);
        }
    }

    finish(record, { cancel = false, delay = 0, closeTerminal = false } = {}) {
        if (record.closed) { return false; }
        record.closed = true;
        this.running.delete(record);
        this.byTerminal.delete(record.terminal);
        if (this.interactive === record) { this.interactive = null; }

        if (record.traceId != null) {
            if (cancel) { this.traceService?.cancel?.(record.traceId); }
            this.traceService?.release?.(record.traceId);
        }
        record.reader?.dispose({ cleanupDelayMs: delay });
        record.controlSession?.dispose({ cleanupDelayMs: delay });

        this.finished.add(record);
        const cleanup = () => {
            this.finished.delete(record);
            try {
                if (closeTerminal) { record.terminal?.dispose?.(); }
            } catch (error) {
                this.logger.error?.("Error closing the CLRS terminal:", error);
            } finally {
                try { record.files.dispose(); }
                catch (error) { this.logger.error?.("Error removing the CLRS run directory:", error); }
            }
        };
        if (delay > 0) { this.defer(cleanup, delay)?.unref?.(); }
        else { cleanup(); }
        return true;
    }

    dispose() {
        const previous = this.lastInteractiveTerminal;
        const wasActive = previous != null && this.interactive?.terminal === previous;
        for (const record of this.running) { this.close(record); }
        if (!wasActive) { previous?.dispose?.(); }
        this.lastInteractiveTerminal = null;
        // Al cerrarse VS Code, lo aplazado no llega a ocurrir.
        for (const { files, awaitsOrder } of this.finished) {
            if (awaitsOrder) { continue; }
            try { files.dispose(); }
            catch { /* Aún en uso: lo reintenta lo aplazado, o la próxima ventana. */ }
        }
    }
}

function sameSource(left, right) {
    if (typeof left !== "string" || typeof right !== "string") { return false; }
    const normalize = value => process.platform === "win32" ? path.normalize(value).toLowerCase() : path.normalize(value);
    return normalize(left) === normalize(right);
}
