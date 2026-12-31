/**
 * El hilo que habla con `clrs lsp` por `askSdk`: mientras contesta, quien pregunta está parado y no podría atender a un proceso.
 */
import { workerData } from "node:worker_threads";

import { LanguageConnection } from "../../extension/sdk/LanguageConnection.js";

const { command, folder, signal, port } = workerData;
const connection = new LanguageConnection(command, { folder, onNotice() {}, onRequest() {}, onClose() {} });
const ready = connection.request("initialize", { capabilities: {} });

port.on("message", async ({ notices, method, params }) => {
    let answer;

    try {
        await ready;
        notices.forEach(([name, data]) => connection.notify(name, data));
        answer = { result: await connection.request(method, params) };
    } catch (error) {
        answer = { error: error.message };
    }
    port.postMessage(answer);
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
});
