// El panel compilado, dentro de un marco como en VS Code, con la CSP real. Sólo
// el anfitrión es simulado: los eventos de ratón y teclado son del navegador.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createWebviewContentSecurityPolicy } from "../../extension/commands/webview/WebViewContent.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../../src/api/shared/webview.js";
import { ExecutionTraceService } from "../../src/runtime/ExecutionTraceService.js";
import { applyPlan, createController, createServices, createSession } from "../../test/support/DiagramHostHarness.js";
import { TestCoverageStore } from "../../extension/testing/TestCoverageStore.js";
import { TestResultStore } from "../../extension/testing/TestResultStore.js";
import { withChromium } from "../architecture/chromium.mjs";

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

const HOST_TOOLS = `window.outbox = [];
// Lo que la política de contenidos impidió. El panel no debe intentar nada así.
window.blocked = [];
window.panel = {
    // Trabajo desde esta llamada: piezas del dibujo y fotogramas sin él.
    watchWork() {
        this.workObserver?.disconnect();
        const canvas = this.document.querySelector(".diagram-canvas"), window = frames[0], started = performance.now();
        const watch = this.watch = { added: 0, removed: 0, moved: 0, blank: 0, longest: 0 };
        // Ni los adornos de estado ni las puntas resaltadas son del dibujo.
        const drawn = node => node.nodeType === 1 && !node.closest("[data-clrs-transient], marker");
        const count = nodes => [...nodes].filter(drawn).reduce((sum, node) => sum + 1 + node.querySelectorAll("*").length, 0);
        this.workObserver = new MutationObserver(records => {
            for (const { type, target, addedNodes, removedNodes } of records) {
                if (type === "attributes") { watch.moved += !target.closest("[data-clrs-transient], marker") && !target.matches(".svg-pan-zoom_viewport"); continue; }
                watch.added += count(addedNodes);
                watch.removed += count(removedNodes);
            }
        });
        this.workObserver.observe(canvas, { childList: true, subtree: true, attributes: true, attributeFilter: ["d", "transform", "points", "x", "y", "width", "height", "r"] });
        let previous = started;
        const frame = () => {
            if (this.watch !== watch) { return; }
            const now = performance.now();
            watch.longest = Math.max(watch.longest, now - previous);
            if (!canvas.querySelector("svg .node")) { watch.blank += now - previous; }
            previous = now;
            window.requestAnimationFrame(frame);
        };
        window.requestAnimationFrame(frame);
    },
    async worked() {
        await this.settle();
        const { watch } = this;
        this.watch = null;
        this.workObserver.disconnect();
        const { blank, longest, ...pieces } = watch;
        return { ...pieces, blank: Math.round(blank), longest: Math.round(longest) };
    },
    get document() { return frames[0].document; },
    post(message) { frames[0].postMessage(message, "*"); },
    get svg() { return this.document.querySelector(".diagram-canvas svg"); },
    get canvas() { return this.document.querySelector(".diagram-canvas"); },
    // Un dibujo está en curso mientras el lienzo se declara ocupado. Puede
    // sustituir al SVG anterior o actualizarlo en su sitio.
    get busy() { return this.canvas.getAttribute("aria-busy") === "true"; },
    // Cuenta los dibujos terminados.
    watchDrawings() {
        this.finished ??= 0;
        if (!this.canvas || this.observed === this.canvas) { return; }
        this.observed = this.canvas;
        this.drawingObserver?.disconnect();
        // Cada valor por separado: dos dibujos pueden terminar seguidos.
        this.drawingObserver = new MutationObserver(records => {
            for (const [i, { oldValue, target }] of records.entries()) {
                const value = i + 1 < records.length ? records[i + 1].oldValue : target.getAttribute("aria-busy");
                if (oldValue === "true" && value === null) { this.finished++; }
            }
        });
        this.drawingObserver.observe(this.canvas, { attributes: true, attributeFilter: ["aria-busy"], attributeOldValue: true });
    },
    expectRender() {
        this.watchDrawings();
        this.expected = this.finished + 1;
    },
    rendered() {
        return Boolean(this.canvas && !this.busy && this.svg?.querySelector(".node") &&
            (this.expected === undefined || this.finished >= this.expected));
    },
    entity(id) { return this.svg.querySelector('[data-clrs-identity-id="' + CSS.escape(id) + '"]'); },
    owner(x, y) {
        const hit = this.document.elementFromPoint(x, y)?.closest(".node, .diagram-edge");
        return hit?.dataset.clrsIdentityId ?? hit?.dataset.clrsEdgeHitboxFor ?? null;
    },
    // Un punto de la figura o de la línea que el navegador le atribuya.
    point(id) {
        const element = this.entity(id);
        if (!element) { return null; }
        const candidates = [];
        if (element.matches(".node")) {
            const box = element.getBoundingClientRect();
            candidates.push([box.x + box.width / 2, box.y + box.height / 2]);
        } else {
            const length = element.getTotalLength(), matrix = element.getScreenCTM();
            for (const at of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
                const { x, y } = element.getPointAtLength(length * at).matrixTransform(matrix);
                candidates.push([x, y]);
            }
        }
        return candidates.find(([x, y]) => this.owner(x, y) === id) ?? null;
    },
    identities() { return [...this.svg.querySelectorAll('[tabindex="0"]')].map(element => element.dataset.clrsIdentityId ?? null); },
    focused() {
        const { activeElement } = this.document;
        return activeElement?.dataset?.clrsIdentityId || activeElement?.name || activeElement?.textContent?.trim().slice(0, 40) || null;
    },
    // El formulario anterior sigue montado mientras termina de cerrarse.
    get form() { return this.document.querySelector(".diagram-editor-presence:not(.diagram-editor-presence-closing) [role=dialog]"); },
    button(text) { return [...this.form?.querySelectorAll("button") ?? []].find(button => button.textContent.trim() === text); },
    middle(element) {
        element.scrollIntoView({ block: "nearest" });
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x + width / 2, y + height / 2];
    },
    edit(name) {
        const field = this.form?.querySelector('[name="' + name + '"]');
        field?.focus();
        field?.select();
        return Boolean(field);
    },
    countDrawings() {
        this.watchDrawings();
        this.drawingsBefore = this.finished;
    },
    get drawings() { return this.finished - this.drawingsBefore; },
    dialog() {
        const dialog = this.form;
        return dialog && {
            kind: dialog.querySelector(".diagram-node-editor-eyebrow").textContent.trim(),
            title: dialog.querySelector("h2").textContent.trim(),
            placement: dialog.querySelector(".diagram-insertion-placement")?.textContent ?? null,
            figures: [...dialog.querySelectorAll("[role=option] small")].map(item => item.textContent.trim()),
            fields: Object.fromEntries([...dialog.querySelectorAll("input, textarea")].map(field => [field.name, field.value])),
            canDelete: [...dialog.querySelectorAll("button")].some(button => button.textContent.trim() === "Eliminar" && !button.disabled),
            canAccept: [...dialog.querySelectorAll("button")].some(button => button.textContent.trim() === "Aceptar" && !button.disabled),
            error: dialog.querySelector("[role=alert]")?.textContent.trim() ?? null
        };
    },
    selected() { return [...this.svg.querySelectorAll('[aria-pressed="true"]')].map(element => element.dataset.clrsIdentityId); },
    // El dibujo se mueve en el fotograma siguiente al de la orden.
    async settle() { for (let i = 0; i < 3; i++) { await new Promise(resolve => frames[0].requestAnimationFrame(resolve)); } },
    rect(element) {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left, top, right, bottom };
    },
    // La figura sin sus adornos de estado.
    figure(id) {
        const shape = this.entity(id)?.querySelector(":scope > :is(rect, polygon, path, circle), :scope > g:not(.label, .clrs-diagram-state) > :is(rect, polygon, path, circle)");
        return shape ? this.rect(shape) : null;
    },
    get matrix() {
        const { a, e, f } = this.svg.querySelector(".svg-pan-zoom_viewport").getScreenCTM();
        return { zoom: a, x: e, y: f };
    },
    // Lienzo que no tapan las barras ni los paneles laterales.
    free() {
        const area = this.rect(this.document.querySelector(".diagram-canvas"));
        const cover = selector => { const element = this.document.querySelector(selector); return element && this.rect(element); };
        area.top = cover(".diagram-toolbar-floating")?.bottom ?? area.top;
        area.bottom = cover(".diagram-execution-toolbar")?.top ?? area.bottom;
        area.right = this.form ? this.rect(this.form).left : area.right;
        area.left = cover(".diagram-includes-panel")?.right ?? area.left;
        return area;
    },
    figures() { return [...this.svg.querySelectorAll(".node")].map(node => this.rect(node)); },
    minimap() {
        const map = this.document.querySelector(".diagram-minimap");
        if (!map) { return null; }
        const { left, top } = map.getBoundingClientRect();
        const box = this.rect(map.querySelector(".diagram-minimap-viewport"));
        return { left: box.left - left - 1, top: box.top - top - 1, right: box.right - left - 1, bottom: box.bottom - top - 1,
            width: map.clientWidth, height: map.clientHeight };
    },
    labelOf(node) { return node.querySelector("text")?.textContent.replace(/\\s+/gu, " ").trim() ?? ""; },
    labels() { return [...this.svg.querySelectorAll(".node")].map(node => this.labelOf(node)).filter(Boolean).sort(); },
    // Lo que cada figura comunica además de su texto.
    facts() {
        const facts = {};
        for (const node of this.svg.querySelectorAll(".node")) {
            const name = this.labelOf(node);
            const { clrsDiagnosticCount: problems, clrsCoverage: coverage } = node.dataset;
            const fact = {
                ...(problems && { problems: Number(problems), invalid: node.getAttribute("aria-invalid"), badge: Boolean(node.querySelector('[data-state="diagnostic"]')) }),
                ...(coverage && { coverage, coverageBadge: Boolean(node.querySelector('[data-state="coverage-' + coverage + '"]')) }),
                ...(node.getAttribute("aria-current") && { cursor: true })
            };
            if (Object.keys(fact).length) { facts[name] = fact; }
        }
        return facts;
    },
    notice() {
        const notice = this.document.querySelector(".diagram-diagnostics");
        return notice && { role: notice.getAttribute("role"), lines: [...notice.querySelectorAll("strong, pre")].map(line => line.textContent.trim()) };
    },
    text(selector) { return this.document.querySelector(selector)?.textContent.replace(/\\s+/gu, " ").trim() ?? null; },
    texts(selector) { return [...this.document.querySelectorAll(selector)].map(item => item.textContent.replace(/\\s+/gu, " ").trim()); },
    // Deja sólo el lienzo: ni barras, ni avisos, ni la cuadrícula del fondo.
    bare(hidden) {
        for (const element of this.document.querySelectorAll(".diagram-toolbar-floating, .diagram-execution-toolbar, .diagram-minimap, .diagram-files-dock, .diagram-diagnostics, .diagram-coverage-legend")) {
            element.style.visibility = hidden ? "hidden" : "";
        }
        for (const element of this.document.querySelectorAll("body, .flow-app, .diagram-preview, .diagram-canvas-container, .diagram-canvas")) {
            element.style.backgroundImage = hidden ? "none" : "";
        }
    },
    // El lienzo a tamaño real y en píxeles enteros, desde el inicio o el final.
    place(source, end) {
        const [x, y, width, height] = /viewBox="([^"]+)"/u.exec(source)[1].split(/[\\s,]+/u).map(Number);
        const at = (start, size, limit) => Math.round(end && size > limit ? limit - size : 0) - start;
        const viewer = this.svg.querySelector(".svg-pan-zoom_viewport"), { left, top } = this.svg.getBoundingClientRect();
        this.previous ??= [viewer.getAttribute("transform"), viewer.style.transform];
        const matrix = "matrix(1,0,0,1," + (Math.round(at(x, width, 1160) + left) - left) + "," + (Math.round(at(y, height, 860) + top) - top) + ")";
        viewer.setAttribute("transform", matrix);
        viewer.style.transform = matrix;
        return { x: Math.max(0, at(x, width, 1160) + x), y: Math.max(0, at(y, height, 860) + y), width: Math.floor(Math.min(width, 1160)), height: Math.floor(Math.min(height, 860)) };
    },
    unplace() {
        const viewer = this.svg.querySelector(".svg-pan-zoom_viewport");
        if (this.previous) { viewer.setAttribute("transform", this.previous[0]); viewer.style.transform = this.previous[1]; }
        this.previous = null;
    },
    // El archivo como lo abriría un visor, justo encima de lo que se ve.
    async overlay(source) {
        document.querySelector("#exported")?.remove();
        if (!source) { return null; }
        const [x, y, width, height] = /viewBox="([^"]+)"/u.exec(source)[1].split(/[\\s,]+/u).map(Number);
        const { x: left, y: top } = this.matrix;
        const image = document.createElement("img");
        image.id = "exported";
        image.src = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }));
        const background = frames[0].getComputedStyle(this.document.documentElement).getPropertyValue("--diagram-background");
        // Sin escalar: el tamaño del archivo puede no ser entero.
        image.style.cssText = "position:fixed;pointer-events:none;object-fit:none;object-position:0 0;background:" + background + ";left:" + (left + x) + "px;top:" + (top + y) +
            "px;width:" + Math.ceil(width) + "px;height:" + Math.ceil(height) + "px";
        document.body.append(image);
        await image.decode();
        return { natural: [image.naturalWidth, image.naturalHeight], size: [width, height] };
    },
    // Proporción de píxeles que se distinguen a simple vista entre dos capturas.
    async difference(first, second) {
        const read = async data => {
            const image = new Image();
            image.src = "data:image/png;base64," + data;
            await image.decode();
            // Reducida: medio píxel de suavizado no es una diferencia visible.
            const canvas = document.createElement("canvas");
            canvas.width = image.width >> 2; canvas.height = image.height >> 2;
            const context = canvas.getContext("2d");
            context.imageSmoothingQuality = "high";
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            return context.getImageData(0, 0, canvas.width, canvas.height);
        };
        const [a, b] = [await read(first), await read(second)];
        let changed = 0, drawn = 0;
        for (let i = 0; i < a.data.length; i += 4) {
            const differs = (first, second, j, limit) => [0, 1, 2].some(channel => Math.abs(first.data[i + channel] - second.data[j + channel]) > limit);
            if (differs(a, a, 0, 12)) { drawn++; }
            if (differs(a, b, i, 40)) { changed++; }
        }
        return { changed, drawn, ratio: changed / Math.max(1, drawn) };
    },
    // Los renglones de un rótulo SVG, tengan o no elementos tspan.
    lines(root) { return [...root.querySelectorAll("tspan, text:not(:has(tspan))")].filter(line => line.textContent.trim()); },
    // Renglones donde el navegador juntó o quitó espacios.
    collapsed(root) { return this.lines(root).filter(line => line.getNumberOfChars() !== line.textContent.length).map(line => line.textContent); },
    // Cada pieza dibujada: su forma, su sitio, su color y su texto.
    pieces(root) {
        const view = root.ownerDocument.defaultView;
        return [...root.querySelectorAll(".clrs-scope :is(rect, polygon, path, circle, tspan, text:not(:has(tspan)))")]
            .filter(item => !item.closest("[data-clrs-transient], .clrs-diagram-edge-hitbox")).map(item => {
                const { fill, stroke, strokeWidth, strokeDasharray } = view.getComputedStyle(item);
                const shape = ["d", "points", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r"].map(name => item.getAttribute(name)).filter(value => value !== null);
                const isLine = ["text", "tspan"].includes(item.localName);
                return [isLine ? "texto" : item.localName, item.closest(".node")?.getAttribute("transform") ?? "", ...shape, fill, stroke, strokeWidth, strokeDasharray,
                    Boolean(item.getAttribute("marker-end")), isLine ? item.textContent : ""].join(" ");
            });
    },
    // El documento exportado, solo en una página sin estilos de la extensión.
    async open(source, font = null) {
        const parsed = new DOMParser().parseFromString(source, "image/svg+xml");
        if (parsed.querySelector("parsererror")) { return { error: parsed.querySelector("parsererror").textContent.slice(0, 200) }; }
        document.querySelector("#standalone")?.remove();
        const frame = document.createElement("iframe");
        frame.id = "standalone";
        frame.style.cssText = "position:fixed;left:0;top:0;width:1200px;height:900px;visibility:hidden";
        const loaded = new Promise(resolve => { frame.onload = resolve; });
        frame.srcdoc = "<!doctype html><body style='margin:0'>";
        document.body.append(frame);
        await loaded;
        const root = frame.contentDocument.importNode(parsed.documentElement, true);
        frame.contentDocument.body.append(root);
        if (font) {
            root.setAttribute("font-family", font);
            for (const style of root.querySelectorAll("style")) { style.textContent = style.textContent.replace(/font-family:[^;}]+/gu, "font-family:" + font); }
        }
        await frame.contentDocument.fonts.ready;
        const { x, y, width, height } = root.getBBox();
        const boxes = [...root.querySelectorAll(".node")].map(node => {
            const shape = node.querySelector(":scope > :is(rect, polygon, path, circle), :scope > g:not(.label) > :is(rect, polygon, path, circle)");
            const lines = this.lines(node), outer = shape?.getBoundingClientRect(), inner = lines.map(line => line.getBoundingClientRect());
            return { text: lines.map(line => line.textContent).join("\\n"), shape: outer && [outer.left, outer.top, outer.right, outer.bottom],
                label: inner.length ? [Math.min(...inner.map(box => box.left)), Math.min(...inner.map(box => box.top)), Math.max(...inner.map(box => box.right)), Math.max(...inner.map(box => box.bottom))] : null };
        });
        // Cuánto cambia el ancho escrito a cada renglón respecto del natural.
        const stretch = Math.max(0, ...[...root.querySelectorAll("text[textLength]")].map(line => {
            const copy = line.cloneNode(true);
            copy.removeAttribute("textLength");
            line.after(copy);
            const natural = copy.getComputedTextLength();
            copy.remove();
            return Math.abs(natural - Number(line.getAttribute("textLength")));
        }));
        const result = { stretch, collapsed: this.collapsed(root), bounds: [x, y, width, height], viewBox: root.getAttribute("viewBox").split(/[\\s,]+/u).map(Number), size: [root.getAttribute("width"), root.getAttribute("height")].map(Number),
            boxes, pieces: this.pieces(root), names: [...new Set([...root.querySelectorAll("*")].map(item => item.localName))].sort(),
            texts: [...root.querySelectorAll(".node, .diagram-edge-label, .diagram-scope-frame, .diagram-scope-title")].map(item => this.lines(item).map(line => line.textContent).join("\\n")).filter(text => text.trim()) };
        frame.remove();
        return result;
    },
    // Lo que se ve de la ejecución en este instante. Las figuras que no se
    // editan, como el Fin global, no llevan identidad: sólo se cuentan.
    playback() {
        const all = selector => [...this.svg.querySelectorAll(selector)];
        const ids = selector => all(selector).map(element => element.dataset.clrsIdentityId ?? "sin identidad").sort();
        const action = label => this.document.querySelector('.execution-actions [aria-label="' + label + '"]');
        return {
            status: this.document.querySelector(".execution-status").textContent.trim(),
            counter: this.document.querySelector(".execution-counter").textContent.trim(),
            description: this.document.querySelector(".execution-flow-description")?.textContent ?? "",
            active: ids(".node.clrs-diagram-execution-active"), visited: ids(".node.clrs-diagram-execution-visited"),
            error: ids('.node[data-clrs-contour="execution-error"]'), waiting: ids('.node[data-clrs-contour="execution-waiting"]'),
            edges: all(".diagram-edge.clrs-diagram-execution-visited").length,
            pulses: all(".clrs-diagram-playback-comet").length,
            enabled: ["Primer paso", "Paso anterior", "Paso siguiente", "Último paso"].filter(label => !action(label).disabled),
            playing: Boolean(action("Pausar ejecución"))
        };
    },
    activeFigure() {
        const shape = this.svg.querySelector(".node.clrs-diagram-execution-active")
            ?.querySelector(":scope > :is(rect, polygon, path, circle), :scope > g:not(.label, .clrs-diagram-state) > :is(rect, polygon, path, circle)");
        return shape ? this.rect(shape) : null;
    },
    async press(label) {
        this.document.querySelector('.execution-actions [aria-label="' + label + '"]').click();
        await this.settle();
    },
    // Momento de cada cambio del contador.
    watchCounter() {
        this.ticks = [];
        this.counterObserver?.disconnect();
        const counter = this.document.querySelector(".execution-counter");
        this.counterObserver = new MutationObserver(() => this.ticks.push([performance.now(), counter.textContent.trim()]));
        this.counterObserver.observe(counter, { childList: true, characterData: true, subtree: true });
    },
    // Avanza un paso y mide el cometa y la llegada hasta que terminan.
    async measurePulse(label = "Paso siguiente") {
        const window = frames[0], started = performance.now();
        const pulses = new Set(), arrivals = new Set();
        // La duración programada es exacta; la observada depende de la carga.
        let pulsed = 0, planned = 0, ended = 0;
        this.document.querySelector('.execution-actions [aria-label="' + label + '"]').click();
        for (let idle = 0; idle < 8;) {
            await new Promise(resolve => window.requestAnimationFrame(resolve));
            const running = this.svg.getAnimations({ subtree: true }).filter(animation =>
                !animation.transitionProperty && !animation.animationName && animation.playState === "running");
            for (const { effect } of running) {
                const { target } = effect, { endTime, progress } = effect.getComputedTiming();
                planned = Math.max(planned, endTime);
                const comet = target.closest(".clrs-diagram-playback-comet");
                if (comet) {
                    pulses.add(comet);
                    if (target.matches(".clrs-diagram-playback-trace")) { pulsed = endTime; }
                }
                else if (progress !== null) { arrivals.add(target.closest(".node")?.dataset.clrsIdentityId ?? "sin identidad"); }
            }
            if (running.length) { ended = performance.now() - started; idle = 0; } else { idle++; }
        }
        return { pulses: pulses.size, arrivals: [...arrivals], pulsed, planned, ended, left: this.svg.querySelectorAll(".clrs-diagram-playback-comet").length };
    },
    choose(label, value) {
        const field = this.document.querySelector('[aria-label="' + label + '"]');
        const { HTMLSelectElement, HTMLInputElement, Event } = frames[0];
        const type = field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
        Object.getOwnPropertyDescriptor(type.prototype, "value").set.call(field, value);
        field.dispatchEvent(new Event(type === HTMLSelectElement ? "change" : "input", { bubbles: true }));
    },
    center(selector) { return this.middle(this.document.querySelector(selector)); }
};`;

/** Sirve una compilación de Vite en 127.0.0.1 con el marco del anfitrión. */
async function servePanel(dist) {
    const pages = {
        "/host.html": ["text/html", () => HOST_PAGE], "/host-tools.js": ["text/javascript", () => HOST_TOOLS],
        "/vscode-api.js": ["text/javascript", () => VSCODE_API],
        "/panel.html": ["text/html", async () => (await readFile(path.join(dist, "index.html"), "utf8"))
            .replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${createWebviewContentSecurityPolicy(
                { cspSource: origin }, { mode: "diagram" })}"><script src="/vscode-api.js"></script>`)]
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

/** Órdenes sobre el panel abierto. Las coordenadas son las de la ventana. */
function createPanelDriver(command) {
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
 * Une el panel del navegador con el controlador real y documentos en memoria.
 * `files` son los demás archivos del proyecto: sólo se leen, salvo que se abran.
 */
async function openPanel(command, url, source, { main = "programa.clrs", files = {} } = {}) {
    const driver = createPanelDriver(command);
    const services = createServices({ ...files, [main]: source });
    const panel = {
        latencyMs: 0, trace: new ExecutionTraceService(), coverage: new TestCoverageStore(), testResults: new TestResultStore(),
        services, revealed: [], picks: [], saved: []
    };
    const listeners = { document: new Map(), selection: new Map() };
    const listen = kind => (document, listener) => {
        listeners[kind].set(document, listener);
        return { dispose: () => { if (listeners[kind].get(document) === listener) { listeners[kind].delete(document); } } };
    };
    function openDocument(name, text, { selection = null, origin, ...options } = {}) {
        const session = createSession(name, text, options);
        // Una traza o una cobertura sólo pertenece a la revisión que se ejecutó.
        const current = ({ sourcePath, documentVersion }) => sourcePath === session.filePath &&
            (documentVersion == null || documentVersion === session.version);
        session.matchesExecutionTrace = current;
        session.matchesTestCoverage = current;
        session.getSelection = () => selection;
        session.select = location => { selection = location; };
        if (origin) { session.getSourceOrigin = () => origin; }
        return session;
    }
    const session = openDocument(main, source);
    const opened = new Map([[main, session]]);
    const change = document => listeners.document.get(document)?.();
    // Como en la extensión: los resultados de ▶ llegan por la traza.
    panel.testResults.follow(panel.trace);
    const host = createController(session, services, {
        controller: { executionTraceService: panel.trace, testCoverageStore: panel.coverage, testResultStore: panel.testResults },
        host: {
            schedule(callback, ms) { const timer = setTimeout(callback, ms); return { dispose: () => clearTimeout(timer) }; },
            onDocumentChange: listen("document"), onSelectionChange: listen("selection"),
            async revealLocation(document, location) { panel.revealed.push([document.fileName, location]); return true; },
            async saveSvg(svg) { panel.saved.push(svg); return true; },
            async pickIncludeKind() { return panel.picks.shift() ?? null; },
            async pickIncludeFile() { return panel.picks.shift() ?? null; },
            // VS Code conserva un documento abierto, con su versión.
            async openIncludedDocument(document, sourceId) {
                if (!opened.has(sourceId)) { opened.set(sourceId, openDocument(sourceId, services.files[sourceId])); }
                return opened.get(sourceId);
            },
            async applySourceEdits(document, plan) {
                if (panel.latencyMs) { await delay(panel.latencyMs); }
                document.edit(applyPlan(document.getSource(), plan));
                await driver.evaluate("panel.expectRender()");
                change(document);
                return true;
            }
        }
    });
    let sent = 0;
    const intents = [];
    const requests = [];
    // El mismo protocolo validado en ambos sentidos. Se atiende en orden.
    async function pump() {
        for (const raw of await driver.evaluate("outbox.splice(0)")) {
            const message = decodeVisualizationMessage("diagram", "webview_to_host", raw);
            requests.push(message.type);
            if (message.type === "diagram-edit") { intents.push(message.intent); }
            // Ejecutar un programa necesita la terminal de VS Code.
            if (["execute-document", "stop-document"].includes(message.type)) { continue; }
            await host.send(message);
        }
        // Lo que el Host envía seguido llega seguido, como en VS Code.
        const messages = host.posted.slice(sent).map(message => createVisualizationMessage("diagram", "host_to_webview", message));
        sent += messages.length;
        if (messages.length) { await driver.evaluate(`${JSON.stringify(messages)}.forEach(message => panel.post(message))`); }
    }
    const until = (read, failure, timeoutMs = 8000) => driver.until(async () => { await pump(); return read(); }, failure, timeoutMs);
    const state = expression => driver.evaluate(expression);
    await driver.navigate(url);
    await driver.until(() => state('typeof panel === "object"'), "No cargó la página del anfitrión.", 30_000);
    await until(() => state("panel.rendered()"), "El panel no dibujó el programa.", 30_000);
    const rendered = () => until(() => state("panel.rendered()"), "No se dibujó la nueva revisión.");
    // Una revisión que se ve igual no se dibuja: si el lienzo no está ocupado
    // tras unos fotogramas, no hacía falta.
    async function updated() {
        // En un archivo grande el Host espera a que se deje de escribir.
        await until(() => !host.controller.revisionRefresh, "El Host no envió la revisión.");
        await pump();
        await state("panel.settle()");
        const patience = Date.now() + 150;
        await until(async () => await state("panel.rendered()") || (Date.now() > patience && await state("!panel.busy")),
            "No se dibujó la nueva revisión.");
        await state("panel.expected = undefined");
    }
    // Deja a la vista todas las figuras, fuera de las barras. El visor las mueve
    // en el fotograma siguiente: medirlas antes daría la posición anterior.
    async function showAll() {
        await driver.click(await state(`panel.center('[aria-label="Ajustar diagrama completo"]')`));
        await state("panel.settle()");
    }
    await showAll();
    /** Cierra y vuelve a abrir la vista, como al cerrar el panel en VS Code. */
    async function reopen() {
        await state("(() => { outbox.length = 0; frames[0].closing = true; panel.expected = undefined; frames[0].location.reload(); })()");
        const reached = condition => async () => { try { return await state(`!frames[0].closing && ${condition}`); } catch { return false; } };
        await driver.until(reached("outbox.length > 0"), "La vista no se volvió a abrir.", 30_000);
        // Ha pedido el programa y aún no lo tiene: dibujar algo sería enseñar otro.
        await delay(120);
        assert.equal(await state("Boolean(panel.svg)"), false, "Dibujó antes de recibir el programa.");
        await until(reached("panel.rendered()"), "La vista abierta de nuevo no dibujó el programa.", 30_000);
    }
    return Object.assign(panel, {
        driver, session, host, intents, requests, until, state, pump, rendered, updated, reopen, openDocument,
        /** Mueve el cursor del editor. */
        select(location, document = host.controller.document) {
            document.select(location);
            listeners.selection.get(document)?.();
        },
        /** Cambia el texto sin esperar un dibujo: puede no hacer falta. */
        type(source, document = host.controller.document) {
            document.edit(source);
            change(document);
        },
        /** Cambio externo del documento, como Deshacer o escribir en el editor. */
        async write(source, { announce = true, fit = true } = {}) {
            session.edit(source);
            if (!announce) { return; }
            await driver.evaluate("panel.expectRender()");
            change(session);
            await updated();
            if (fit) { await showAll(); }
        }
    });
}

/**
 * Ejecuta `exercise(panel, shard)` en paneles recién abiertos y une sus
 * resultados. Todo lo que crea queda en una carpeta temporal que se elimina.
 * `readable` conserva los nombres del código, para analizar un perfil.
 */
export async function runPanels({ browser, shards = 1, source, workspace, exercise, size = [1200, 1500], readable = false }) {
    const temp = await realpath(os.tmpdir());
    const folder = await mkdtemp(path.join(temp, "clrs-panel-"));
    try {
        const server = await servePanel(await compile(folder, readable));
        const started = performance.now();
        const open = shard => withChromium(browser, async scratch => {
            const page = path.join(scratch, "start.html");
            await writeFile(page, "<!doctype html>");
            return page;
        }, async command => {
            const panel = await openPanel(command, server.url, source, workspace);
            const part = await exercise(panel, shard);
            const blocked = await panel.state("blocked");
            if (blocked.length) { part.problems.push("Bloqueado por la política de contenidos: " + [...new Set(blocked)].join(", ")); }
            return part;
        },
        [`--window-size=${size.join(",")}`, "--force-device-scale-factor=1"]);
        try {
            const parts = await Promise.all(Array.from({ length: shards }, (_, shard) => open(shard)));
            return {
                results: new Map(parts.flatMap(part => [...part.results])), problems: parts.flatMap(part => part.problems),
                seconds: (performance.now() - started) / 1000
            };
        } finally { server.close(); }
    } finally {
        if (path.dirname(folder) === temp) { await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 }); }
    }
}

/** Muestra los fallos. Devuelve cuántos hay. */
export function reportPanels({ results, problems, seconds }) {
    console.log(`${results.size} comprobaciones correctas, ${problems.length} fallos, ${seconds.toFixed(0)} s`);
    for (const problem of problems) { console.log("  - " + problem.slice(0, 600)); }
    return problems.length;
}
