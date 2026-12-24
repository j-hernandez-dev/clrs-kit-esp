import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

// Sólo páginas de ensayo locales, con un perfil desechable por ejecución.
export async function withChromium(executable, prepare, run, flags = []) {
    if (!executable || !path.isAbsolute(executable)) { throw new Error("Indica la ruta absoluta a Edge o Chromium."); }
    const temp = await realpath(os.tmpdir());
    const scratch = await mkdtemp(path.join(temp, "clrs-webview-render-"));
    const profile = path.join(scratch, "profile");
    let child, port, session;
    async function getTargets(endpoint) {
        const response = await fetch(`http://127.0.0.1:${port}${endpoint}`, { signal: AbortSignal.timeout(2000) });
        return response.json();
    }

    try {
        const page = await prepare(scratch);
        let launchError;
        const pageUrl = pathToFileURL(page).href;
        child = spawn(executable, ["--headless=new", ...flags, "--disable-gpu", "--disable-background-networking", "--disable-extensions",
            "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "--remote-debugging-port=0",
            "--remote-debugging-address=127.0.0.1", pageUrl], { windowsHide: true, stdio: "ignore" });
        child.on("error", error => { launchError = error; });
        port = await until(async () => {
            if (launchError) { throw launchError; }
            try { return (await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split(/\r?\n/u)[0]; }
            catch (error) { if (error.code !== "ENOENT") { throw error; } }
        }, "No arrancó Chromium con el perfil temporal.");
        assert.match(port, /^\d{1,5}$/u);
        const target = await until(async () => (await getTargets("/json/list")).find(tab => tab.url === pageUrl),
            "Chromium no abrió la página de prueba.");
        const endpoint = `ws://127.0.0.1:${port}${new URL(target.webSocketDebuggerUrl).pathname}`;
        session = await connect(endpoint);
        return await run(session.send);
    } finally {
        session?.close();
        if (/^\d{1,5}$/u.test(port ?? "")) {
            try {
                const browser = await getTargets("/json/version");
                const control = await connect(`ws://127.0.0.1:${port}${new URL(browser.webSocketDebuggerUrl).pathname}`);
                await control.send("Browser.close");
            } catch { child?.kill(); }
        } else { child?.kill(); }
        // Se elimina únicamente el directorio creado por mkdtemp para este ensayo.
        if ((await realpath(scratch)) === scratch && path.dirname(scratch) === temp) {
            await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
        }
    }
}

export async function until(read, failure) {
    for (let attempts = 0; attempts < 100; attempts += 1) {
        const value = await read();
        if (value) { return value; }
        await delay(100);
    }
    throw new Error(failure);
}

// Una conexión por página. Abrir una por orden agota los puertos en un ensayo
// largo, y Chromium descarta con ella el estado que se le haya pedido emular.
async function connect(endpoint) {
    const socket = new WebSocket(endpoint);
    const pending = new Map();
    let sequence = 0;
    function fail() {
        for (const { reject } of pending.values()) { reject(new Error("Chromium cerró la conexión de prueba.")); }
        pending.clear();
    }
    await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", () => reject(new Error("Chromium rechazó la conexión de prueba.")), { once: true });
    });
    socket.addEventListener("close", fail);
    socket.addEventListener("message", event => {
        const reply = JSON.parse(event.data);
        const request = pending.get(reply.id);
        if (!request) { return; }
        pending.delete(reply.id);
        if (reply.error) { request.reject(new Error(reply.error.message)); } else { request.resolve(reply.result); }
    });
    return {
        send(method, params = {}, timeoutMs = 2000) {
            return new Promise((resolve, reject) => {
                const id = ++sequence;
                const timeout = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error(`Chromium no respondió a ${method}.`));
                }, timeoutMs);
                const settle = callback => value => { clearTimeout(timeout); callback(value); };
                pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
                socket.send(JSON.stringify({ id, method, params }));
            });
        },
        close() { socket.close(); }
    };
}
