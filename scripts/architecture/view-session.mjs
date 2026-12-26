// Una vista compilada, dentro de un marco como en VS Code y con la CSP real, servida
// en 127.0.0.1. Sólo el anfitrión es simulado: el ratón y el teclado son del navegador.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createWebviewContentSecurityPolicy } from "../../extension/commands/webview/WebViewContent.js";
import { withChromium } from "./chromium.mjs";

const frontend = fileURLToPath(new URL("../../frontend/", import.meta.url));

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".woff2": "font/woff2" };

const HOST_PAGE = `<!doctype html><meta charset="utf-8"><body style="margin:0">
<script src="/host-tools.js"></script>
<iframe src="/panel.html" style="border:0;width:100vw;height:100vh;display:block"></iframe>`;

// Se ejecuta en el marco antes que la aplicación.
const VSCODE_API = `window.acquireVsCodeApi = () => ({
    postMessage: message => parent.outbox.push(message), getState() {}, setState() {}
});
addEventListener("securitypolicyviolation", event => parent.blocked.push(event.violatedDirective + " " + event.blockedURI + " " + event.sample));`;

/**
 * Sirve una compilación de Vite con el marco del anfitrión. `tools` es un guion de esa
 * página, donde quedan `outbox`, los mensajes de la vista, y `blocked`, lo que impidió
 * la política de contenidos.
 */
async function serveView(dist, { mode, tools }) {
    const pages = {
        "/host.html": ["text/html", () => HOST_PAGE], "/host-tools.js": ["text/javascript", () => `window.outbox = [];
window.blocked = [];
${tools}`],
        "/vscode-api.js": ["text/javascript", () => VSCODE_API],
        "/panel.html": ["text/html", async () => (await readFile(path.join(dist, "index.html"), "utf8"))
            .replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${createWebviewContentSecurityPolicy(
                { cspSource: origin }, { mode })}"><meta name="clrs-webview-mode" content="${mode}"><script src="/vscode-api.js"></script>`)]
    };
    let origin = "";
    const server = http.createServer(async (request, response) => {
        const { pathname } = new URL(request.url, "http://127.0.0.1");
        try {
            if (pages[pathname]) {
                const [type, read] = pages[pathname];
                response.setHeader("content-type", type);
                response.end(await read());
                return;
            }
            const file = path.join(dist, path.normalize(pathname));
            if (!file.startsWith(path.resolve(dist))) { throw new Error("Fuera de la compilación."); }
            response.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
            response.end(await readFile(file));
        } catch {
            response.statusCode = 404;
            response.end();
        }
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    origin = "http://127.0.0.1:" + server.address().port;
    return { url: origin + "/host.html", close: () => server.close() };
}

/** Órdenes sobre la vista abierta. Las coordenadas son las de la ventana. */
export function createViewDriver(command) {
    async function evaluate(expression) {
        const { result, exceptionDetails } = await command("Runtime.evaluate",
            { expression, awaitPromise: true, returnByValue: true }, 15_000);
        if (exceptionDetails) { throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text); }
        return result.value;
    }
    async function until(read, failure, timeoutMs = 8000) {
        for (const end = Date.now() + timeoutMs; Date.now() < end;) {
            const value = await read();
            if (value) { return value; }
            await delay(12);
        }
        throw new Error(typeof failure === "function" ? await failure() : failure);
    }
    const KEYS = { Enter: 13, Escape: 27, Tab: 9, Delete: 46, " ": 32 };
    return {
        command, evaluate, until,
        async click([x, y]) {
            const mouse = { x, y, button: "left", clickCount: 1 };
            await command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
            await command("Input.dispatchMouseEvent", { type: "mousePressed", ...mouse });
            await command("Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse });
        },
        async press(key, modifiers = 0) {
            const code = { key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: KEYS[key], modifiers };
            await command("Input.dispatchKeyEvent", { type: "keyDown", ...code, ...(key === "Enter" && { text: "\r" }), ...(key === " " && { text: " " }) });
            await command("Input.dispatchKeyEvent", { type: "keyUp", ...code });
        },
        async insertText(text) { await command("Input.insertText", { text }); },
        async drag(from, to) {
            const button = { button: "left", clickCount: 1 };
            await command("Input.dispatchMouseEvent", { type: "mousePressed", x: from[0], y: from[1], ...button });
            for (let i = 1; i <= 4; i++) {
                await command("Input.dispatchMouseEvent", { type: "mouseMoved", button: "left", buttons: 1,
                    x: from[0] + (to[0] - from[0]) * i / 4, y: from[1] + (to[1] - from[1]) * i / 4 });
            }
            await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: to[0], y: to[1], ...button });
        },
        resize: (width, height) => command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }),
        async wheel([x, y], deltaY) {
            await command("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY });
        },
        navigate: url => command("Page.navigate", { url }, 10_000),
        /** Imagen PNG de un recuadro de la ventana. */
        async shot({ x, y, width, height }) {
            return (await command("Page.captureScreenshot", { format: "png", clip: { x, y, width, height, scale: 1 } }, 10_000)).data;
        },
        reduceMotion: reduce => command("Emulation.setEmulatedMedia",
            { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "" }] })
    };
}

const run = promisify(execFile);
async function compile(folder, readable) {
    const dist = path.join(folder, "dist");
    await run(process.execPath, [path.join(frontend, "node_modules/vite/bin/vite.js"), "build", frontend,
        "--outDir", dist, "--emptyOutDir", ...(readable ? ["--minify", "false"] : [])]);
    return dist;
}

/**
 * Compila las vistas y entrega a `use` la dirección de la página del anfitrión y cómo
 * abrir un navegador en ella. Todo lo que crea queda en una carpeta temporal que se
 * elimina. `readable` conserva los nombres del código, para analizar un perfil.
 *
 * @template Result
 * @param {{ browser: string, mode: string, tools?: string, size?: [number, number], readable?: boolean }} options
 * @param {(view: { url: string, open: <Part>(run: (command: Function) => Promise<Part>) => Promise<Part> }) => Promise<Result>} use
 */
export async function withView({ browser, mode, tools = "", size = [1200, 1500], readable = false }, use) {
    const temp = await realpath(os.tmpdir());
    const folder = await mkdtemp(path.join(temp, "clrs-panel-"));
    try {
        const server = await serveView(await compile(folder, readable), { mode, tools });
        try {
            return await use({
                url: server.url,
                open: run => withChromium(browser, async scratch => {
                    const page = path.join(scratch, "start.html");
                    await writeFile(page, "<!doctype html>");
                    return page;
                }, run, [`--window-size=${size.join(",")}`, "--force-device-scale-factor=1"])
            });
        } finally { server.close(); }
    } finally {
        if (path.dirname(folder) === temp) { await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); }
    }
}
