import { spawn } from "node:child_process";
import path from "node:path";

/** En el Host, los argumentos nunca pasan por un intérprete de comandos. */
export function spawnProcess(start, command, args, options) {
    return start(command, args, { ...options, shell: false });
}

/** Cancela sólo al hijo propio; el grupo POSIX exige un lanzamiento detached. */
export function terminateProcess(child, {
    signal = "SIGTERM", grouped = false, treeOnWindows = false, platform = process.platform,
    environment = process.env, start = spawn, killGroup = process.kill
} = {}) {
    const stillRunning = () => child?.exitCode == null && child?.signalCode == null;
    const stopChild = () => {
        if (!stillRunning()) { return; }
        try { child?.kill?.(signal); } catch { /* El hijo pudo cerrar entre la comprobación y la señal. */ }
    };
    if (!stillRunning()) { return; }
    const pid = child?.pid;
    if (Number.isSafeInteger(pid) && pid > 0) {
        if (platform === "win32" && treeOnWindows) {
            try {
                const root = environment.SystemRoot ?? environment.SYSTEMROOT ?? "C:\\Windows";
                const killer = spawnProcess(start, path.win32.join(root, "System32", "taskkill.exe"),
                    ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
                killer.once("error", stopChild);
                killer.once("close", code => { if (code !== 0) { stopChild(); } });
                return;
            } catch { /* Sigue con la señal directa. */ }
        } else if (platform !== "win32" && grouped) {
            try { killGroup(-pid, signal); return; } catch { /* El grupo pudo terminar. */ }
        }
    }
    stopChild();
}

/** Captura acotada. En modo interactivo el flujo de terminal no se trunca. */
export function appendProcessOutput(current, chunk, maximum, onLimit = () => {}, tail = false) {
    const output = current + String(chunk);
    if (output.length <= maximum) { return output; }
    onLimit();
    return tail ? output.slice(-maximum) : output.slice(0, maximum);
}

/** La evidencia tiene un tope; el consumidor interactivo puede mostrar todos los fragmentos. */
export function captureProcessStream(stream, { maximum, onLimit, onChunk }) {
    let text = "";
    let truncated = false;
    stream?.setEncoding?.("utf8");
    stream?.on?.("data", chunk => {
        const value = String(chunk);
        text = appendProcessOutput(text, value, maximum, () => {
            truncated = true;
            onLimit?.();
        });
        onChunk?.(value);
    });
    return Object.freeze({
        get text() { return text; },
        get truncated() { return truncated; }
    });
}
