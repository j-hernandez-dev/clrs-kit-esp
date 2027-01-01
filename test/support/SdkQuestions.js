import { MessageChannel, receiveMessageOnPort, Worker } from "node:worker_threads";

import { SDK } from "./InstalledSdk.js";

/** Cuánto se espera una respuesta. */
const PATIENCE_MS = 60_000;

const signal = new Int32Array(new SharedArrayBuffer(4));
let port = null;

function open() {
    const { port1, port2 } = new MessageChannel();
    const worker = new Worker(new URL("./SdkThread.js", import.meta.url), {
        workerData: { command: SDK.command, folder: SDK.folder, signal, port: port2 }, transferList: [port2], execArgv: []
    });

    // Cuando ya no hay nada que preguntar, no mantiene vivas las pruebas.
    worker.unref();
    port1.unref();

    return port1;
}

/**
 * Pregunta a CLRS SDK y espera la respuesta aquí mismo. Así las pruebas de lo que se calcula a partir de un árbol, que no
 * espera a nada, tampoco lo hacen.
 *
 * @param {string} method
 * @param {any} params
 * @param {readonly [method: string, params: any][]} [notices] lo que tiene que saber antes
 */
export function askSdk(method, params, notices = []) {
    port ??= open();
    Atomics.store(signal, 0, 0);
    port.postMessage({ notices, method, params });

    const limit = Date.now() + PATIENCE_MS;

    // El aviso de la respuesta anterior puede llegar ahora: despertar no basta, tiene que estar la de esta pregunta.
    while (Atomics.load(signal, 0) === 0) {
        if (Atomics.wait(signal, 0, 0, Math.max(0, limit - Date.now())) === "timed-out") {
            throw new Error(`CLRS SDK no contestó a ${method}.`);
        }
    }

    const { result, error } = receiveMessageOnPort(port).message;

    if (error != null) { throw new Error(error); }

    return result;
}
