import { spawn } from "node:child_process";

import { ApplicationError } from "../../src/api/shared/application.js";

const HEADER_END = "\r\n\r\n";
// Al cerrar su entrada termina solo. Esto es por si no lo hiciera.
const FAREWELL_MS = 2000;
const COMPLAINT_LIMIT = 2000;

/**
 * Habla con un `clrs dap`. Los mensajes son los del Debug Adapter Protocol.
 *
 * Avisa de cada evento, de lo que pide el servidor y, una sola vez, de que terminó.
 */
export class SdkConnection {
    #child;
    #pending = new Map();
    #chunks = [];
    #size = 0;
    #expected = null;
    #sequence = 0;
    #complaint = "";
    #isClosed = false;

    /**
     * @param {string} command el ejecutable `clrs`
     * @param {{
     *   folder: string, onEvent: (event: string, body: any) => void,
     *   onRequest: (command: string, args: any) => void, onClose: (reason: string) => void,
     *   open?: typeof spawn
     * }} options
     */
    constructor(command, { folder, onEvent, onRequest, onClose, open = spawn }) {
        this.onEvent = onEvent;
        this.onRequest = onRequest;
        this.onClose = onClose;
        this.#child = open(command, ["dap"], { cwd: folder, stdio: "pipe", windowsHide: true });
        this.#child.on("error", error => this.#close(error.message));
        this.#child.on("close", () => this.#close(this.#complaint.trim()));
        // Escribir a un proceso que ya terminó no es un fallo: `close` avisa.
        this.#child.stdin.on("error", () => {});
        this.#child.stdout.on("data", chunk => this.#receive(chunk));
        this.#child.stderr.on("data", chunk => {
            this.#complaint = (this.#complaint + chunk).slice(-COMPLAINT_LIMIT);
        });
    }

    /** @returns {Promise<any>} lo que contesta. Falla si se niega, o si termina antes. */
    request(command, args = {}) {
        if (this.#isClosed) { return Promise.reject(closed("")); }

        const seq = this.#send({ type: "request", command, arguments: args });

        return new Promise((resolve, reject) => { this.#pending.set(seq, { resolve, reject }); });
    }

    /** Se despide: el programa que esté en marcha termina. */
    dispose() {
        if (this.#child.exitCode != null || this.#child.stdin.writableEnded) { return; }

        this.#child.stdin.end();
        setTimeout(() => this.#child.kill(), FAREWELL_MS).unref();
    }

    #send(message) {
        const seq = this.#sequence += 1;
        const content = Buffer.from(JSON.stringify({ seq, ...message }), "utf8");

        if (this.#child.stdin.writable) {
            this.#child.stdin.write(`Content-Length: ${content.length}${HEADER_END}`);
            this.#child.stdin.write(content);
        }

        return seq;
    }

    /** Un mensaje puede llegar en varias partes, y varios, en una. */
    #receive(chunk) {
        this.#chunks.push(chunk);
        this.#size += chunk.length;

        // Unir las partes sólo cuando hay un mensaje entero: uno con muchos pasos llega en cientos.
        while (this.#size > 0 && (this.#expected == null || this.#size >= this.#expected)) {
            const buffer = this.#chunks.length === 1 ? this.#chunks[0] : Buffer.concat(this.#chunks);

            this.#chunks = [buffer];
            if (this.#expected == null) {
                const end = buffer.indexOf(HEADER_END);

                if (end < 0) { return; }

                const length = /Content-Length: *(\d+)/iu.exec(buffer.toString("latin1", 0, end))?.[1];

                this.#expected = Number(length ?? 0);
                this.#keep(buffer.subarray(end + HEADER_END.length));
            } else {
                const text = buffer.toString("utf8", 0, this.#expected);

                this.#keep(buffer.subarray(this.#expected));
                this.#expected = null;
                if (text !== "") { this.#attend(JSON.parse(text)); }
            }
        }
    }

    #keep(rest) {
        this.#chunks = rest.length === 0 ? [] : [rest];
        this.#size = rest.length;
    }

    #attend(message) {
        switch (message.type) {
            case "event":
                this.onEvent(message.event, message.body ?? {});
                break;
            case "response": {
                const pending = this.#pending.get(message.request_seq);

                this.#pending.delete(message.request_seq);
                if (message.success) {
                    pending?.resolve(message.body ?? {});
                } else {
                    pending?.reject(ApplicationError.invalidRequest(message.message));
                }
                break;
            }
            case "request":
                this.#answer(message);
        }
    }

    #answer({ seq, command, arguments: args }) {
        let problem = null;

        try {
            this.onRequest(command, args);
        } catch (error) {
            problem = error.publicMessage ?? error.message;
        }
        this.#send({
            type: "response", request_seq: seq, command, success: problem == null, ...(problem == null ? { body: {} } : { message: problem })
        });
    }

    #close(reason) {
        if (this.#isClosed) { return; }

        this.#isClosed = true;
        for (const { reject } of this.#pending.values()) { reject(closed(reason)); }
        this.#pending.clear();
        this.onClose(reason);
    }
}

function closed(reason) {
    return ApplicationError.invalidRequest(`CLRS SDK terminó antes de tiempo.${reason === "" ? "" : ` ${reason}`}`);
}
