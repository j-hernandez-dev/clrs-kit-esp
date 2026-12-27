import { existsSync, unlinkSync, writeFileSync } from "node:fs";

const TERMINATION_GRACE_MS = 300;
const RETRY_MS = 20;
// Las que un programa puede no haber leído todavía. Suele ser una.
const MAXIMUM_ORDERS = 32;

/**
 * El canal por el que el editor dirige un programa: un archivo con los puntos de
 * interrupción y las órdenes. Cada escritura lleva también las órdenes anteriores,
 * con su número, porque el programa puede no haberlas leído: así dos seguidas no
 * se pisan, y repetir una escritura que falló nunca es un error.
 */
export class ExecutionControlFileSession {
    #sequence = 0;
    #orders = [];
    #breakpoints = [];
    #stopOnEntry = false;
    #terminationTimer = null;
    #retryTimer = null;
    #isDisposed = false;

    constructor(options) {
        this.controlPath = options.controlPath;
        this.logger = options.logger ?? console;
        this.fileSystem = options.fileSystem ?? { existsSync, unlinkSync, writeFileSync };
        this.setTimeout = options.setTimeout ?? globalThis.setTimeout;
        this.clearTimeout = options.clearTimeout ?? globalThis.clearTimeout;
        this.onTerminateTimeout = options.onTerminateTimeout ?? null;
    }

    start({ breakpoints = [], stopOnEntry = false } = {}) {
        this.#stopOnEntry = stopOnEntry === true;
        this.setBreakpoints(breakpoints);

        return this;
    }

    setBreakpoints(breakpoints) {
        this.#breakpoints = [...breakpoints];
        this.#write();
    }

    pause() { this.#order("pause"); }

    continue() { this.#order("continue"); }

    stepIn() { this.#order("stepIn"); }

    stepOver() { this.#order("stepOver"); }

    stepOut() { this.#order("stepOut"); }

    terminate() {
        this.#order("terminate");

        if (this.onTerminateTimeout != null && !this.#isDisposed) {
            this.clearTimeout(this.#terminationTimer);
            this.#terminationTimer = this.setTimeout(() => {
                if (!this.#isDisposed) { this.onTerminateTimeout(); }
            }, TERMINATION_GRACE_MS);
        }
    }

    /** Otro programa va a leer el canal: las órdenes que recibió el anterior no son para él. */
    clearOrders() {
        this.#orders = [];
        this.#write();
    }

    dispose({ cleanupDelayMs = 0 } = {}) {
        if (this.#isDisposed) { return; }

        this.#isDisposed = true;
        this.clearTimeout(this.#terminationTimer);
        this.clearTimeout(this.#retryTimer);

        if (cleanupDelayMs > 0) {
            this.setTimeout(() => this.#removeFile(), cleanupDelayMs);
        } else {
            this.#removeFile();
        }
    }

    #order(command) {
        this.#orders = [...this.#orders, { sequence: this.#sequence + 1, command }].slice(-MAXIMUM_ORDERS);
        this.#write();
    }

    #write() {
        if (this.#isDisposed) { return; }

        this.#sequence += 1;
        this.#save();
    }

    #save(isRetry = false) {
        this.clearTimeout(this.#retryTimer);

        try {
            this.fileSystem.writeFileSync(this.controlPath, `${JSON.stringify({
                version: 2,
                sequence: this.#sequence,
                orders: this.#orders,
                breakpoints: this.#breakpoints,
                stopOnEntry: this.#stopOnEntry
            })}\n`, "utf8");
        } catch (error) {
            // En Windows, otro proceso puede tener el archivo ocupado un momento.
            if (!isRetry) { this.logger.error?.("Error writing CLRS execution control:", error); }
            this.#retryTimer = this.setTimeout(() => {
                if (!this.#isDisposed) { this.#save(true); }
            }, RETRY_MS);
        }
    }

    #removeFile() {
        try {
            if (this.fileSystem.existsSync(this.controlPath)) { this.fileSystem.unlinkSync(this.controlPath); }
        } catch (error) {
            this.logger.error?.("Error removing CLRS execution control:", error);
        }
    }
}
