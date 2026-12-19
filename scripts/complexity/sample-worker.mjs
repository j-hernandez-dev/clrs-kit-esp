import { parentPort, workerData } from "node:worker_threads";
import { runSample } from "../../test/support/ComplexitySampling.js";

parentPort.postMessage(await runSample(workerData));
