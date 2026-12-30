import { SdkProcess, describeEarlyEnd } from "./SdkProcess.js";

/** Alguien ya no quiere la respuesta. */
const CANCELLED = -32800;

/** El servidor se negó a contestar. `message` es para la persona. */
export class LanguageRequestError extends Error {
    constructor(message, code = null) {
        super(message);
        this.name = "LanguageRequestError";
        this.code = code;
    }

    get isCancelled() {
        return this.code === CANCELLED;
    }
}

/** Habla con un `clrs lsp`. Los mensajes son los del Language Server Protocol. */
export class LanguageConnection {
    #process;
    #pending = new Map();
    #lastId = 0;

    /**
     * @param {string} command el ejecutable `clrs`
     * @param {{
     *   folder: string, onNotice: (method: string, params: any) => void,
     *   onRequest: (method: string, params: any) => void, onClose: (reason: string) => void, open?: any
     * }} options
     */
    constructor(command, { folder, onNotice, onRequest, onClose, open }) {
        this.onNotice = onNotice;
        this.onRequest = onRequest;
        this.#process = new SdkProcess(command, {
            order: "lsp", folder, open,
            onMessage: message => this.#attend(message),
            onClose: reason => {
                for (const { reject } of this.#pending.values()) { reject(new LanguageRequestError(describeEarlyEnd(reason))); }
                this.#pending.clear();
                onClose(reason);
            }
        });
    }

    /**
     * @param {any} [token] el de VS Code: si se cancela, el servidor deja de buscar la respuesta
     * @returns {Promise<any>} Falla con `LanguageRequestError`.
     */
    request(method, params, token = null) {
        if (this.#process.isClosed) { return Promise.reject(new LanguageRequestError(describeEarlyEnd(""))); }

        const id = this.#lastId += 1;
        const answer = new Promise((resolve, reject) => { this.#pending.set(id, { resolve, reject }); });
        const subscription = token?.onCancellationRequested?.(() => this.notify("$/cancelRequest", { id }));

        this.#process.send({ jsonrpc: "2.0", id, method, params });

        return subscription == null ? answer : answer.finally(() => subscription.dispose());
    }

    notify(method, params) {
        this.#process.send({ jsonrpc: "2.0", method, params });
    }

    dispose() {
        this.#process.dispose();
    }

    #attend({ id, method, params, result, error }) {
        if (method == null) {
            const pending = this.#pending.get(id);

            this.#pending.delete(id);
            if (error == null) {
                pending?.resolve(result);
            } else {
                pending?.reject(new LanguageRequestError(error.message, error.code));
            }
        } else if (id == null) {
            this.onNotice(method, params);
        } else {
            this.onRequest(method, params);
            this.#process.send({ jsonrpc: "2.0", id, result: null });
        }
    }
}
