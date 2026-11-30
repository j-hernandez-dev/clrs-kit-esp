import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

import { createWebviewContentSecurityPolicy } from "../../extension/commands/webview/WebViewContent.js";
import { assertStandaloneDiagramSvg } from "../../extension/security/StandaloneDiagramSvg.js";

const executable = process.argv[2];
if (!executable || !path.isAbsolute(executable)) { throw new Error("Indica la ruta absoluta a Edge o Chromium."); }
const temp = await realpath(os.tmpdir());
const scratch = await mkdtemp(path.join(temp, "clrs-webview-render-"));
const profile = path.join(scratch, "profile");
let child, port;

try {
    await build({
        entryPoints: [fileURLToPath(new URL("../../test/fixtures/webview/render-probe.js", import.meta.url))],
        outfile: path.join(scratch, "render-probe.js"),
        bundle: true, platform: "browser", format: "iife", minify: true, logLevel: "error"
    });
    const policy = createWebviewContentSecurityPolicy({ cspSource: "file:" }, { mode: "diagram" });
    const page = path.join(scratch, "index.html");
    await writeFile(page, `<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${policy}">` +
        '</head><body><div id="diagram" style="width:1000px;height:700px"></div><script src="render-probe.js"></script></body></html>');
    let launchError;
    const pageUrl = pathToFileURL(page).href;
    child = spawn(executable, ["--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-extensions",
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
    const encoded = await until(() => command(endpoint, "Runtime.evaluate", {
        expression: "document.getElementById('clrs-render-result')?.dataset.output", returnByValue: true
    }).then(message => message.result?.value), "Chromium no completó el renderizado.");
    const evidence = JSON.parse(decodeURIComponent(encoded));
    assert.equal(evidence.error, undefined);
    assert.ok(evidence.paths > 0, "Se conservaron marcadores y flechas.");
    assert.ok(evidence.labels.some(label => label.includes(evidence.literal)), JSON.stringify(evidence.labels));
    assert.equal(evidence.hasStyle, true, "Se conservó la hoja de presentación generada por Mermaid.");
    assert.match(evidence.svg, /<style>[^<]*\.edge-pattern-dotted/u);
    assert.match(evidence.svg, /<text\b/u);
    assert.match(evidence.svg, /A &amp; B &lt;img src=x&gt;.*#60;.*\$\$x\$\$/u);
    assert.doesNotMatch(evidence.svg, /<foreignObject\b|<img\b|svg-pan-zoom_viewport/iu);
    assertStandaloneDiagramSvg(evidence.svg);
    assert.match(evidence.preview, /<span>Texto<\/span>/u);
    assert.doesNotMatch(evidence.preview, /onload=|<style|<img|<a\b|https:\/\/example\.invalid/u);
    console.log("Chromium: vista previa y SVG autónomo válidos; se conservaron etiquetas, marcadores y flechas.");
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

async function until(read, failure) {
    for (let attempts = 0; attempts < 100; attempts += 1) {
        const value = await read();
        if (value) { return value; }
        await delay(100);
    }
    throw new Error(failure);
}

async function getTargets(endpoint) {
    const response = await fetch(`http://127.0.0.1:${port}${endpoint}`, { signal: AbortSignal.timeout(2000) });
    return response.json();
}

function command(endpoint, method, params = {}) {
    return new Promise((resolve, reject) => {
        const socket = new WebSocket(endpoint);
        const timeout = setTimeout(() => { socket.close(); reject(new Error(`Chromium no respondió a ${method}.`)); }, 2000);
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
