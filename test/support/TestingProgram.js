import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { SDK } from "./InstalledSdk.js";

/** Los procesos abiertos: uno por cada orden, que contesta en el mismo orden en que se le pregunta. */
const processes = new Map();

function open(order) {
    const pending = [];
    const child = spawn(SDK.testingProgram, [order], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
    // Sólo mantiene vivas las pruebas mientras falta alguna respuesta.
    const hold = isHeld => [child, child.stdin, child.stdout].forEach(part => isHeld ? part.ref() : part.unref());

    createInterface({ input: child.stdout }).on("line", line => {
        pending.shift().resolve(JSON.parse(line));
        if (pending.length === 0) { hold(false); }
    });
    child.once("error", error => pending.splice(0).forEach(({ reject }) => reject(error)));
    child.once("close", () => {
        processes.delete(order);
        pending.splice(0).forEach(({ reject }) => reject(new Error("El programa de pruebas del SDK terminó antes de tiempo.")));
    });

    return request => new Promise((resolve, reject) => {
        hold(true);
        pending.push({ resolve, reject });
        child.stdin.write(`${JSON.stringify(request)}\n`);
    });
}

/**
 * Pregunta al programa de pruebas del SDK. `testkit/src/main.rs`, en `clrs-sdk`, dice qué hace con cada orden.
 *
 * @param {"evaluate"|"measure"} order
 * @param {any} request
 * @returns {Promise<any>}
 */
export function askTestingProgram(order, request) {
    if (!processes.has(order)) { processes.set(order, open(order)); }

    return processes.get(order)(request);
}
