import {
    createCliApplication
} from "../application/composition/createCliApplication.js";
import { resolveCliExtensionRoot } from "../infrastructure/gui/resolveCliExtensionRoot.js";
import { createProgramEnvironment } from "../infrastructure/process/ProcessEnvironment.js";
import {
    completeRuntimeTrace,
    configureRuntimeTrace,
    createTestTrace
} from "./runtime/CliTraceConfiguration.js";

const environment = createProgramEnvironment();
const {
    sourceArgs,
    traceFile
} = configureRuntimeTrace(
    process.argv.slice(2),
    environment
);
const controller = new AbortController();
const cancel = () => controller.abort();
const terminationSignals = process.platform === "win32" ? ["SIGINT", "SIGTERM"] : ["SIGINT", "SIGTERM", "SIGHUP"];
for (const signal of terminationSignals) { process.on(signal, cancel); }
const application = createCliApplication({ extensionRoot: resolveCliExtensionRoot(import.meta.url),
    nodeCommand: process.execPath, signal: controller.signal, environment, testTrace: createTestTrace(traceFile) });
let exitCode;
try { ({ exitCode } = await application.execute(sourceArgs)); }
finally {
    for (const signal of terminationSignals) { process.off(signal, cancel); }
    application.dispose();
}

completeRuntimeTrace(
    traceFile,
    exitCode === 0
        ? "correct"
        : "error"
);

process.exitCode = exitCode;
