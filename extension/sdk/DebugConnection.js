import { ApplicationError } from "../../src/api/shared/application.js";
import { SdkProcess, describeEarlyEnd } from "./SdkProcess.js";

/**
 * Habla con un `clrs dap`. Los mensajes son los del Debug Adapter Protocol.
 *
 * Avisa de cada evento, de lo que pide el servidor y, una sola vez, de que terminó.
 */
export class DebugConnection {
    #process;
    #pending = new Map();
    #sequence = 0;

    /**
     * @param {string} command el ejecutable `clrs`
     * @param {{
     *   folder: string, onEvent: (event: string, body: any) => void,
     *   onRequest?: (command: string, args: any) => void, onClose: (reason: string) => void,
     *   open?: any
     * }} options `onRequest` falla si no puede hacer lo que se le pide.
     */
    constructor(command, {
        folder, onEvent, onClose, open,
        onRequest = request => { throw new Error(`CLRS Kit Español no puede hacer «${request}».`); }
    }) {
        this.onEvent = onEvent;
        this.onRequest = onRequest;
        this.#process = new SdkProcess(command, {
            order: "dap", folder, open,
            onMessage: message => this.#attend(message),
            onClose: reason => {
                for (const { reject } of this.#pending.values()) { reject(closed(reason)); }
                this.#pending.clear();
                onClose(reason);
            }
        });
    }

    /** @returns {Promise<any>} lo que contesta. Falla si se niega, o si termina antes. */
    request(command, args = {}) {
        if (this.#process.isClosed) { return Promise.reject(closed("")); }

        const seq = this.#send({ type: "request", command, arguments: args });

        return new Promise((resolve, reject) => { this.#pending.set(seq, { resolve, reject }); });
    }

    /** Se despide: el programa que esté en marcha termina. */
    dispose() {
        this.#process.dispose();
    }

    #send(message) {
        const seq = this.#sequence += 1;

        this.#process.send({ seq, ...message });

        return seq;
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
}

function closed(reason) {
    return ApplicationError.invalidRequest(describeEarlyEnd(reason));
}
