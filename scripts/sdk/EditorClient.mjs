import { spawn } from "node:child_process";

import { uriOf } from "./EditorReference.mjs";

/** Un cliente de LSP: abre documentos en `clrs lsp` y le pregunta. Sus respuestas tienen la misma forma que las de `ReferenceEditor`. */
export class EditorClient {
    #child;
    #pending = new Map();
    /** Lo recibido que todavía no completa un mensaje, y cuántos bytes hacen falta para seguir. */
    #chunks = [];
    #received = 0;
    #needed = 0;
    #lastId = 0;
    #messages = [];
    #diagnostics = new Map();
    #open = [];

    /** @param {string} command el ejecutable `clrs` */
    constructor(command) {
        this.#child = spawn(command, ["lsp"], { stdio: ["pipe", "pipe", "inherit"] });
        this.#child.stdout.on("data", chunk => this.#receive(chunk));
        this.#child.on("exit", () => {
            for (const { reject } of this.#pending.values()) { reject(new Error("El servidor terminó.")); }
        });
    }

    start() {
        return this.request("initialize", {
            capabilities: { textDocument: { completion: { completionItem: { snippetSupport: true } } } },
            initializationOptions: { explanations: true }
        });
    }

    /** Sustituye los documentos abiertos. @param {Record<string, string>} files por su ruta; el primero es el que se consulta */
    open(files) {
        for (const uri of this.#open.splice(0)) { this.notify("textDocument/didClose", { textDocument: { uri } }); }
        this.#diagnostics.clear();
        for (const [path, text] of Object.entries(files).reverse()) {
            const uri = uriOf(path);

            this.#open.push(uri);
            this.notify("textDocument/didOpen", { textDocument: { uri, languageId: "clrs-es", version: 1, text } });
        }
    }

    async ask(method, params) {
        switch (method) {
            case "textDocument/publishDiagnostics": {
                // Lo publicado llega antes que la respuesta a cualquier petición posterior.
                await this.request("textDocument/documentLink", params);

                return this.#diagnostics.get(params.textDocument.uri);
            }
            case "textDocument/prepareRename":
                return this.#answer(method, params, found => found);
            case "textDocument/rename":
                this.#messages = [];

                return this.#answer(method, params, edit => ({ edit, messages: this.#messages }));
            case "textDocument/prepareCallHierarchy": {
                const [item] = await this.request(method, params) ?? [];

                return item == null ? null : [{
                    item: withoutData(item),
                    incoming: describe(await this.request("callHierarchy/incomingCalls", { item }), "from"),
                    outgoing: describe(await this.request("callHierarchy/outgoingCalls", { item }), "to")
                }];
            }
            default:
                return this.request(method, params);
        }
    }

    request(method, params) {
        const id = this.#lastId += 1;

        this.#send({ id, method, params });

        return new Promise((resolve, reject) => { this.#pending.set(id, { resolve, reject }); });
    }

    notify(method, params) { this.#send({ method, params }); }

    async stop() {
        await this.request("shutdown", null);
        this.notify("exit", null);
        await new Promise(resolve => { this.#child.on("close", resolve); });

        return this.#child.exitCode;
    }

    async #answer(method, params, describeResult) {
        try {
            return describeResult(await this.request(method, params));
        } catch (error) {
            return { error: error.message };
        }
    }

    #send(message) {
        const content = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }), "utf8");

        this.#child.stdin.write(`Content-Length: ${content.length}\r\n\r\n`);
        this.#child.stdin.write(content);
    }

    #receive(chunk) {
        this.#chunks.push(chunk);
        this.#received += chunk.length;
        while (this.#received > 0 && this.#received >= this.#needed) {
            const buffer = Buffer.concat(this.#chunks);
            const end = buffer.indexOf("\r\n\r\n");
            const length = end < 0 ? 0 : Number(/Content-Length: (\d+)/u.exec(buffer.toString("latin1", 0, end))[1]);

            this.#needed = end < 0 ? buffer.length + 1 : end + 4 + length;
            this.#chunks = [buffer];
            if (buffer.length < this.#needed) { return; }

            this.#chunks = [buffer.subarray(this.#needed)];
            this.#received -= this.#needed;
            this.#handle(JSON.parse(buffer.toString("utf8", end + 4, this.#needed)));
            this.#needed = 0;
        }
    }

    #handle({ id, method, params, result, error }) {
        if (method === "textDocument/publishDiagnostics") {
            this.#diagnostics.set(params.uri, params.diagnostics);
        } else if (method === "window/showMessage") {
            this.#messages.push(params.message);
        } else if (method == null) {
            const { resolve, reject } = this.#pending.get(id);

            this.#pending.delete(id);
            if (error == null) { resolve(result); } else { reject(new Error(error.message)); }
        }
    }
}

const withoutData = ({ data: _data, ...item }) => item;

function describe(calls, end) {
    return calls.map(call => ({ [end]: withoutData(call[end]), fromRanges: call.fromRanges }));
}
