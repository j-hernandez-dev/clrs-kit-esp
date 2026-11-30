import { spawn } from "node:child_process";
import { GuiDependencyError, checkGuiCancellation } from "./GuiDependencyError.js";
import { createProgramEnvironment } from "../process/ProcessEnvironment.js";
import { appendProcessOutput, spawnProcess, terminateProcess } from "../process/NodeProcessLifecycle.js";

export { createProgramEnvironment as guiProcessEnvironment };

/** Procesos acotados; no ejecuta comandos construidos para un shell. */
export class GuiProcessAdapter {
    constructor(options = {}) {
        this.spawn = options.spawn ?? spawn;
        this.environment = createProgramEnvironment(options.environment);
        this.platform = options.platform ?? process.platform;
    }

    run(command, args, { cwd, signal, timeoutMs = 30_000 } = {}) {
        checkGuiCancellation(signal);
        return new Promise((resolve, reject) => {
            let child, timer, forced, terminationError;
            let stdout = "", stderr = "", settled = false;
            const finish = (error, code) => {
                if (settled) { return; }
                settled = true;
                clearTimeout(timer); clearTimeout(forced);
                signal?.removeEventListener("abort", abort);
                if (error || terminationError) { reject(terminationError ?? error); }
                else { resolve({ code, stdout, stderr }); }
            };
            const stop = error => {
                if (settled || terminationError) { return; }
                terminationError = error;
                const terminate = (signal, treeOnWindows = false) => terminateProcess(child, {
                    signal, grouped: this.platform !== "win32", treeOnWindows,
                    platform: this.platform, environment: this.environment
                });
                if (this.platform === "win32") {
                    terminate("SIGKILL", true);
                } else {
                    forced = setTimeout(() => terminate("SIGKILL"), 500);
                    terminate("SIGTERM");
                }
            };
            const abort = () => stop(new GuiDependencyError("CLRS_GUI_DEP_CANCELLED"));
            try {
                child = spawnProcess(this.spawn, command, args, { cwd, env: this.environment,
                    windowsHide: true, detached: this.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
            } catch (error) { finish(error); return; }
            child.stdout?.setEncoding?.("utf8");
            child.stderr?.setEncoding?.("utf8");
            child.stdout?.on("data", chunk => { stdout = appendProcessOutput(stdout, chunk, 65_536, undefined, true); });
            child.stderr?.on("data", chunk => { stderr = appendProcessOutput(stderr, chunk, 65_536, undefined, true); });
            child.once("error", error => finish(error));
            child.once("close", code => finish(null, code));
            signal?.addEventListener("abort", abort, { once: true });
            timer = setTimeout(() => stop(Object.assign(new Error("Tiempo de proceso agotado."), { code: "ETIMEDOUT" })), timeoutMs);
            if (signal?.aborted) { abort(); }
        });
    }
}

export function requireProcessSuccess(result, code) {
    if (result.code !== 0) {
        // El texto de npm puede contener URL/credenciales; no se adjunta a mensajes públicos.
        const offline = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|ETIMEDOUT/iu.test(result.stderr);
        throw new GuiDependencyError(offline ? "CLRS_GUI_DEP_REGISTRY_UNAVAILABLE" : code,
            new Error(`El proceso terminó con código ${result.code}.`));
    }
    return result;
}
