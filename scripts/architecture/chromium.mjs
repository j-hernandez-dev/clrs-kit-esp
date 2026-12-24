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
    let child, port;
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
        return await run((method, params, timeout) => command(endpoint, method, params, timeout));
    } finally {
        if (/^\d{1,5}$/u.test(port ?? "")) {
            try {
                const browser = await getTargets("/json/version");
                await command(`ws://127.0.0.1:${port}${new URL(browser.webSocketDebuggerUrl).pathname}`, "Browser.close");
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

function command(endpoint, method, params = {}, timeoutMs = 2000) {
    return new Promise((resolve, reject) => {
        const socket = new WebSocket(endpoint);
        const timeout = setTimeout(() => { socket.close(); reject(new Error(`Chromium no respondió a ${method}.`)); }, timeoutMs);
        socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method, params })), { once: true });
        socket.addEventListener("message", event => {
            const reply = JSON.parse(event.data);
            if (reply.id !== 1) { return; }
            clearTimeout(timeout);
            socket.close();
            if (reply.error) { reject(new Error(reply.error.message)); } else { resolve(reply.result); }
        });
        socket.addEventListener("error", () => { clearTimeout(timeout); reject(new Error("Chromium cerró la conexión de prueba.")); }, { once: true });
    });
}
