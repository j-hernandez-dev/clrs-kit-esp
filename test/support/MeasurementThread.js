/**
 * Hilo donde `measureSteps` cuenta los pasos: el mismo código compilado, lejos
 * del seguimiento de promesas de `node:test`. Conserva el último programa
 * compilado, porque sus familias de entradas llegan una tras otra.
 */
import { parentPort } from "node:worker_threads";
import { compileMeasuredFunction, countSteps } from "./EmpiricalComplexityOracle.js";

let latest = { id: null, compiled: null };

parentPort.on("message", async ({ id, program, runs, budget }) => {
    try {
        if (latest.id !== program.id) {
            latest = {
                id: program.id,
                compiled: compileMeasuredFunction(program.source, program.functionName, program)
            };
        }

        parentPort.postMessage({
            id,
            measurements: await countSteps(await latest.compiled, runs, budget)
        });
    } catch (error) {
        parentPort.postMessage({ id, error });
    }
});
