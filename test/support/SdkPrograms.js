import { spawn } from "node:child_process";
import path from "node:path";

import { DebugConnection } from "../../extension/sdk/DebugConnection.js";
import { SdkTrace } from "../../extension/sdk/SdkTrace.js";
import { runSdkTests } from "../../extension/testing/SdkTestRun.js";
import { SDK } from "./InstalledSdk.js";
import { askTestingProgram } from "./TestingProgram.js";

/** Los programas de las pruebas no están en el disco: al SDK se le dan como documentos sin guardar. */
const FOLDER = path.resolve("/p");
const unsavedIn = (folder, texts) => Object.entries(texts).map(([name, text]) => ({ path: path.join(folder, name), text }));
const linesOf = text => text === "" ? [] : text.replace(/\n+$/u, "").split("\n");

/**
 * Ejecuta un programa como `clrs run`.
 *
 * @param {string} source
 * @param {{ files?: Record<string, string>, input?: string }} [options] `files` son los que incluye, por su ruta: él es
 *   `/p/programa.clrs`. `input`, lo que recibe por la entrada, que después se cierra.
 * @returns {Promise<{ status: number, output: string[], errors: string[] }>}
 */
export async function runProgram(source, { files = {}, input = "" } = {}) {
    const { run, errors } = await askTestingProgram("evaluate", { id: "", files: { "/p/programa.clrs": source, ...files }, input });

    if (run === undefined) { throw new Error(`El programa no se puede ejecutar: ${errors}`); }

    const { status, output, error } = JSON.parse(run);

    return { status, output: linesOf(output), errors: linesOf(error) };
}

/**
 * Ejecuta un archivo de pruebas como el panel.
 *
 * @param {string} source
 * @param {{ files?: Record<string, string>, folder?: string, measuresCoverage?: boolean }} [options] `files`, los que incluye, por su
 *   nombre: él es `programa.prueba.clrs`
 * @returns {Promise<import("../../extension/testing/SdkTestRun.js").TestOutcome>}
 */
export function runTests(source, { files = {}, folder = FOLDER, measuresCoverage = false } = {}) {
    return runSdkTests(SDK, {
        program: path.join(folder, "programa.prueba.clrs"), folder, measuresCoverage, selection: null,
        unsaved: unsavedIn(folder, { "programa.prueba.clrs": source, ...files }),
        signal: new AbortController().signal, onStart() {}, onResult() {}
    });
}

/**
 * Ejecuta un programa y anota por dónde pasa, como para su diagrama.
 *
 * @param {string} source
 * @param {{ files?: Record<string, string>, input?: string }} [options] `files`, los que incluye, por su nombre: él es `main.clrs`.
 *   `input`, lo que se escribe en su terminal.
 * @returns {Promise<any[]>} los avisos que recibe `ExecutionTraceService`
 */
export async function followProgram(source, { files = {}, input = "" } = {}) {
    const events = [];
    const trace = new SdkTrace(event => events.push(event));
    const ending = Promise.withResolvers();
    let status = "cancelled";
    const connection = new DebugConnection(SDK.command, {
        folder: SDK.folder,
        onEvent(event, body) {
            switch (event) {
                case "clrs/started": trace.start(body); break;
                case "clrs/steps": trace.addSteps(body); break;
                case "clrs/finished": status = body.status; break;
                case "terminated": ending.resolve();
            }
        },
        // La única petición es que se abra la terminal del programa.
        onRequest(_, { args: [command, ...args] }) {
            spawn(command, args, { stdio: ["pipe", "ignore", "ignore"], windowsHide: true }).stdin.end(input);
        },
        onClose: reason => ending.reject(new Error(reason))
    });

    try {
        await connection.request("initialize", { adapterID: "clrs", clientID: "clrs-kit", supportsRunInTerminalRequest: true });
        await connection.request("launch", {
            program: path.join(FOLDER, "main.clrs"), cwd: FOLDER, unsaved: unsavedIn(FOLDER, { "main.clrs": source, ...files }),
            noDebug: true, console: "integratedTerminal", reports: ["steps"]
        });
        await connection.request("configurationDone");
        await ending.promise;
    } finally {
        connection.dispose();
    }

    return [...events, { type: "end", status }];
}
