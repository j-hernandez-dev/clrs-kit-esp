import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

import { formatDiagnostic } from "../src/api/shared/diagnostics.js";
import { createVisualizationMessage } from "../src/api/shared/webview.js";
import { includesSource } from "../src/language/linking/IncludeHeader.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { VSCodeDiagramHost } from "../extension/adapters/VSCodeDiagramHost.js";
import { WebviewBridge } from "../frontend/src/extension/Bridge.js";
import {
    createIncludesPanelState,
    getCanvasLeftInset,
    getCornerOffset,
    getIncludesPanelMode,
    NARROW_LAYOUT_QUERY,
    receiveIncludes,
    setIncludesPanelOpen
} from "../frontend/src/includes/DiagramIncludesModel.js";
import { DiagramViewportController } from "../frontend/src/navigation/DiagramViewport.js";
import { createController, createServices, createSession } from "./support/DiagramHostHarness.js";

/**
 * Bloque 11 de `incluir`: el panel «Inclusiones» y la ruta de migas
 * con la que se vuelve al archivo anterior.
 */

const FILES = {
    "C:/p/main.clrs": "incluir \"./lib/util.clrs\"\nescribir Doble(1)\n",
    "C:/p/lib/util.clrs": "incluir \"./base.clrs\"\nDoble(x)\n    retornar Base(x) * 2\n",
    "C:/p/lib/base.clrs": "Base(x)\n    retornar x\n"
};

// Ruta de migas -------------------------------------------------------------------------

const include = (index, path, status = "ok", message = null) =>
    ({ index, path, name: path.split("/").at(-1), library: false, status, message });

/** Panel sobre main.clrs, con todos los archivos abribles. */
async function createTrailContext(files = FILES) {
    const services = createServices(files);
    const sessions = [];
    const context = createController(createSession("C:/p/main.clrs", files["C:/p/main.clrs"]), services, {
        host: {
            async openIncludedDocument(document, sourceId) {
                const session = createSession(sourceId, services.files[sourceId]);
                sessions.push(session);
                return session;
            }
        }
    });
    const send = context.send;

    await send({ type: "webview-ready" });

    return {
        ...context,
        services,
        sessions,
        current: () => context.controller.document.fileName,
        trail: () => context.last("diagram-document").trail.map(entry => entry.name).join(" › "),
        async open(path) {
            await send({ type: "include-open", documentVersion: context.controller.document.version, index: 0, path });
            await send({ type: "document-ready", bindingId: context.controller.bindingId });
        },
        async back(step, bindingId = context.controller.bindingId) {
            const result = await send({ type: "trail-open", bindingId, step });
            await send({ type: "document-ready", bindingId: context.controller.bindingId });
            return result;
        },
        /** Cambia un archivo por el que se pasó y deja correr la pausa. */
        change(path, text) {
            if (text == null) { delete services.files[path]; } else { services.files[path] = text; }
            for (const { sourceIds, listener } of [...context.watched]) {
                if (sourceIds.includes(path)) { listener(); }
            }
            for (const entry of context.scheduled.splice(0)) {
                if (!entry.disposed && entry.delay > 0) { entry.callback(); }
            }
        }
    };
}

test("cada archivo abierto desde el panel agrega una miga", async () => {
    const context = await createTrailContext();

    assert.equal(context.trail(), "main.clrs");
    await context.open("./lib/util.clrs");
    await context.open("./base.clrs");
    assert.equal(context.trail(), "main.clrs › util.clrs › base.clrs");
    // Rutas relativas al primer archivo: nunca la carpeta de la persona.
    assert.deepEqual(context.last("diagram-document").trail, [
        { step: 0, name: "main.clrs", path: "main.clrs" },
        { step: 1, name: "util.clrs", path: "lib/util.clrs" },
        { step: 2, name: "base.clrs", path: "lib/base.clrs" }
    ]);
});

test("volver a una miga abre ese archivo y descarta lo que sigue", async () => {
    const context = await createTrailContext();

    await context.open("./lib/util.clrs");
    await context.open("./base.clrs");
    await context.back(1);
    assert.equal(context.current(), "util.clrs");
    assert.equal(context.trail(), "main.clrs › util.clrs");
    assert.equal(context.titles.at(-1), "Diagrama - util.clrs");

    await context.back(0);
    assert.equal(context.current(), "main.clrs");
    assert.equal(context.trail(), "main.clrs");
    assert.equal(context.watched.size, 0, "Sin archivos anteriores no hay nada que vigilar.");
    assert.deepEqual(context.failures, []);
});

test("abrir el diagrama desde otro archivo empieza una ruta nueva y cerrarlo la pierde", async () => {
    const context = await createTrailContext();

    await context.open("./lib/util.clrs");
    context.controller.openDiagram({}, createSession("C:/p/lib/base.clrs", FILES["C:/p/lib/base.clrs"]));
    await context.send({ type: "webview-ready" });
    assert.equal(context.trail(), "base.clrs");

    context.controller.dispose();
    assert.deepEqual(context.controller.trail.describe(), []);
    assert.equal(context.watched.size, 0);
});

test("una miga vieja, la actual o una inexistente no llevan a ninguna parte", async () => {
    const context = await createTrailContext();
    const mainBinding = context.controller.bindingId;

    await context.open("./lib/util.clrs");
    assert.equal((await context.back(0, mainBinding)).value.reason, "stale-binding");
    for (const step of [1, 2, 99]) {
        assert.equal((await context.back(step)).value.reason, "stale-trail");
    }
    assert.equal(context.current(), "util.clrs");
    assert.equal(context.sessions.length, 1);
});

test("la ruta se recorta donde un archivo dejó de incluir al siguiente", async () => {
    const context = await createTrailContext();

    await context.open("./lib/util.clrs");
    await context.open("./base.clrs");
    context.change("C:/p/main.clrs", "escribir 1\n");
    assert.equal(context.trail(), "util.clrs › base.clrs");
    // El número de paso no cambia: la vista puede tener la ruta anterior.
    assert.deepEqual(context.last("diagram-document").trail.map(entry => entry.step), [1, 2]);
    assert.equal((await context.back(0)).value.reason, "stale-trail");
    assert.equal(context.current(), "base.clrs");

    await context.back(1);
    assert.equal(context.trail(), "util.clrs");
});

test("mover la línea con cortar y pegar no pierde el camino de regreso", async () => {
    const context = await createTrailContext();

    await context.open("./lib/util.clrs");
    context.change("C:/p/main.clrs", "escribir Doble(1)\n");
    assert.equal(context.trail(), "util.clrs");
    context.change("C:/p/main.clrs", "incluir \"./lib/../lib/util.clrs\"\nescribir Doble(1)\n");
    assert.equal(context.trail(), "main.clrs › util.clrs");
    await context.back(0);
    assert.equal(context.current(), "main.clrs");
});

test("borrar un archivo de la ruta la recorta; borrar el actual permite volver", async () => {
    const context = await createTrailContext();

    await context.open("./lib/util.clrs");
    await context.open("./base.clrs");
    context.change("C:/p/lib/util.clrs", null);
    assert.equal(context.trail(), "base.clrs");
    context.change("C:/p/lib/util.clrs", FILES["C:/p/lib/util.clrs"]);

    delete context.services.files["C:/p/lib/base.clrs"];
    context.controller.document.document.isClosed = true;
    context.controller.postDocument(context.panel);
    assert.equal(context.trail(), "main.clrs › util.clrs › base.clrs");
    await context.back(1);
    assert.equal(context.current(), "util.clrs");
});

test("con el archivo cerrado en el editor se puede navegar, y cambiarlo vuelve a abrirlo", async () => {
    const context = await createTrailContext();

    await context.open("./lib/util.clrs");
    const closed = context.controller.document;

    closed.document.isClosed = true;
    await context.open("./base.clrs");
    assert.equal(context.trail(), "main.clrs › util.clrs › base.clrs");
    assert.equal(closed.document.isClosed, true, "Pasar a otro archivo no abre el anterior.");

    await context.back(1);
    context.controller.document.document.isClosed = true;
    const { version } = context.controller.document;
    const removal = { type: "include-remove", documentVersion: version, index: 0, path: "./base.clrs" };

    assert.equal((await context.send(removal)).value.removed, true);
    assert.equal(context.controller.document.document.isClosed, false);
    assert.equal(context.applied.length, 1);
});

test("un ciclo de inclusiones regresa a la miga existente", async () => {
    const context = await createTrailContext({
        "C:/p/main.clrs": "incluir \"./b.clrs\"\n",
        "C:/p/b.clrs": "incluir \"./main.clrs\"\n"
    });

    await context.open("./b.clrs");
    assert.equal(context.trail(), "main.clrs › b.clrs");
    await context.open("./main.clrs");
    assert.equal(context.trail(), "main.clrs");
});

test("un archivo incluye a otro si su cabecera lo nombra, aunque el otro ya no exista", () => {
    const resolver = new MemorySourceResolver({
        "C:/p/a.clrs": "incluir \"./sub/../b.clrs\"\nincluir \"mal.clrs\"\nsi x >",
        "C:/p/b.clrs": "",
        "C:/p/c.clrs": "// incluir \"./b.clrs\"\n"
    }, { caseInsensitive: true });

    assert.equal(includesSource(resolver, "C:/p/a.clrs", "C:/p/b.clrs"), true);
    assert.equal(includesSource(resolver, "C:/p/c.clrs", "C:/p/b.clrs"), false);
    assert.equal(includesSource(resolver, "C:/p/nada.clrs", "C:/p/b.clrs"), false);
    assert.equal(includesSource(
        new MemorySourceResolver({ "C:/p/a.clrs": "incluir \"./b.clrs\"" }), "C:/p/a.clrs", "C:/p/b.clrs"
    ), true);
    assert.equal(includesSource(null, "C:/p/a.clrs", "C:/p/b.clrs"), false);
});

test("el host avisa de cambios en el editor y en el disco, solo de esos archivos", () => {
    const listeners = { change: new Set(), close: new Set() };
    const watchers = [];
    const on = set => listener => { set.add(listener); return { dispose: () => set.delete(listener) }; };
    const vscode = {
        Uri: { file: fsPath => ({ fsPath }) },
        RelativePattern: class { constructor(base, pattern) { this.path = base.fsPath + pattern; } },
        workspace: {
            isTrusted: true,
            onDidChangeTextDocument: on(listeners.change),
            onDidCloseTextDocument: on(listeners.close),
            createFileSystemWatcher(pattern) {
                const events = new Set();
                const watcher = {
                    path: pattern.path, events, disposed: false,
                    onDidChange: on(events), onDidCreate: on(events), onDidDelete: on(events),
                    dispose() { watcher.disposed = true; }
                };
                watchers.push(watcher);
                return watcher;
            }
        }
    };
    let changes = 0;
    const resource = new VSCodeDiagramHost(vscode, () => "", {}).onSourcesChange(["C:/p/main.clrs"], () => { changes += 1; });
    const document = fsPath => ({ uri: { scheme: "file", fsPath } });

    for (const listener of listeners.change) {
        listener({ document: document("c:\\p\\main.clrs") });
        listener({ document: document("c:\\p\\otro.clrs") });
        listener({ document: { uri: { scheme: "untitled", fsPath: "C:/p/main.clrs" } } });
    }
    for (const listener of listeners.close) { listener(document("C:\\p\\main.clrs")); }
    assert.equal(changes, 2);
    assert.deepEqual(watchers.map(watcher => watcher.path), ["C:/p/main.clrs"]);
    for (const listener of watchers[0].events) { listener(); }
    assert.equal(changes, 3);

    resource.dispose();
    assert.equal(listeners.change.size + listeners.close.size + watchers[0].events.size, 0);
    assert.equal(watchers[0].disposed, true);
});

// Vista -----------------------------------------------------------------------------------

test("la vista actualiza la ruta sin reiniciar el documento y pide volver por paso", async () => {
    const sent = [];
    const seen = [];
    const bridge = new WebviewBridge({
        eventTarget: null,
        acquireVsCodeApi: () => ({ postMessage: message => sent.push(message) }),
        logger: { warn() {}, error() {} }
    });
    const step = (index, name) => ({ step: index, name, path: name });
    const receive = trail => bridge.handleMessage({
        data: createVisualizationMessage("diagram", "host_to_webview", {
            type: "diagram-document", bindingId: 3, fileName: "b.clrs", trail
        })
    });

    bridge.connect({
        onDocument: () => seen.push("documento"),
        onTrail: trail => seen.push(trail.map(entry => entry.name).join(" › "))
    });
    sent.length = 0;
    assert.equal(bridge.requestTrailOpen(0), false, "Todavía no hay documento enlazado.");
    await receive([step(0, "a.clrs"), step(1, "b.clrs")]);
    await receive([step(1, "b.clrs")]);
    assert.deepEqual(seen, ["documento", "a.clrs › b.clrs", "b.clrs"]);

    // Volver no espera a que el modelo del documento actual sea válido.
    assert.equal(bridge.requestTrailOpen(0), true);
    assert.deepEqual([sent.at(-1).type, sent.at(-1).payload], ["trail-open", { bindingId: 3, step: 0 }]);
});

test("el protocolo rechaza migas mal formadas", () => {
    const response = trail => () => createVisualizationMessage("diagram", "host_to_webview", {
        type: "diagram-document", bindingId: 1, fileName: "a.clrs", trail
    });
    const request = payload => () => createVisualizationMessage("diagram", "webview_to_host", { type: "trail-open", ...payload });

    assert.doesNotThrow(response([{ step: 0, name: "a.clrs", path: "a.clrs" }]));
    assert.throws(response([{ step: -1, name: "a.clrs", path: "a.clrs" }]));
    assert.throws(response([{ step: 0, name: "a.clrs", path: "a.clrs", sourceId: "C:/p/a.clrs" }]));
    assert.throws(response(undefined));
    assert.throws(request({ bindingId: 1 }));
    assert.throws(request({ bindingId: 1, step: 0, path: "C:/p/a.clrs" }));
});

test("el panel empieza abierto si hay inclusiones y cabe; después decide la persona", () => {
    const includes = [include(0, "./a.clrs")];
    const receive = (state, options) => receiveIncludes(state, { editable: true, includes, narrow: false, ...options });
    const initial = createIncludesPanelState();

    assert.equal(receive(initial).open, true);
    assert.equal(receive(initial, { includes: [] }).open, false);
    assert.equal(receive(initial, { narrow: true }).open, false);
    assert.equal(receive(initial, { editable: false }), initial, "Un fragmento no decide nada.");

    const hidden = setIncludesPanelOpen(receive(initial), false);

    assert.equal(receive(hidden, { includes: [...includes, include(1, "./b.clrs")] }), hidden, "Una lista nueva no lo vuelve a abrir.");
    assert.equal(setIncludesPanelOpen(hidden, false), hidden);
});

test("la leyenda, los errores y el ajuste se corren según el panel", () => {
    const open = setIncludesPanelOpen(createIncludesPanelState(), true);
    const closed = setIncludesPanelOpen(open, false);
    const document = { editable: true };

    assert.equal(getIncludesPanelMode({ editable: false }, open), "none");
    assert.equal(getIncludesPanelMode(document, open), "open");
    assert.equal(getIncludesPanelMode(document, closed), "collapsed");

    assert.equal(getCornerOffset("none", false), 0);
    assert.ok(getCornerOffset("open", false) > getCornerOffset("collapsed", false));
    assert.ok(getCornerOffset("collapsed", false) > 0);
    // La pastilla no tapa el diagrama. En una vista angosta el panel va abajo.
    assert.equal(getCanvasLeftInset("collapsed", false), 0);
    assert.ok(getCanvasLeftInset("open", false) > 280);
    assert.equal(getCanvasLeftInset("open", true) + getCornerOffset("open", true), 0);
});

test("los estilos usan el mismo ancho angosto que la vista", () => {
    const css = readFileSync(new URL("../frontend/src/style.css", import.meta.url), "utf8");

    assert.ok(css.includes(`@media ${NARROW_LAYOUT_QUERY} {`));
});

test("los errores se apilan sobre la barra de ejecución y la leyenda según su altura real", () => {
    const read = path => readFileSync(new URL(`../frontend/src/${path}`, import.meta.url), "utf8");
    const css = read("style.css");

    for (const [path, name] of [
        ["preview/ExecutionToolbar.jsx", "--diagram-execution-height"],
        ["preview/DiagramCoverageLegend.jsx", "--diagram-legend-height"],
        ["preview/DiagramPreview.jsx", "--diagram-toolbar-bottom"]
    ]) {
        assert.ok(read(path).includes(`useHeightVariable("${name}"`));
        assert.ok(css.includes(`var(${name}, `));
    }
    // Escribir en la página se confunde con un cambio de tema de VS Code y
    // redibuja el diagrama cada vez que la barra cambia de altura.
    const hook = read("hooks/useHeightVariable.js");
    assert.ok(hook.includes("closest(\".flow-app\")"));
    assert.doesNotMatch(hook, /documentElement/u);
    assert.doesNotMatch(read("preview/DiagramPreview.jsx"), /documentElement\.style/u);
    assert.match(css, /\.diagram-diagnostics \{[^}]*bottom: var\(--diagram-diagnostics-bottom\);/u);
    assert.match(css, /\.diagram-coverage-legend \{[^}]*bottom: var\(--diagram-stack-bottom\);/u);
});

/** svg-pan-zoom reducido a su aritmética: un dibujo de 1000 × 200. */
class ArithmeticPanZoom {
    constructor(width, height) {
        Object.assign(this, { width, height, viewBox: { x: 0, y: 0, width: 1000, height: 200 }, zoomLevel: 1, base: 1, panValue: { x: 0, y: 0 } });
    }
    resize() {}
    setMaxZoom() {}
    fit() { this.base = Math.min(this.width / 1000, this.height / 200); this.zoomLevel = 1; }
    zoom(value) { this.zoomLevel = value; }
    getZoom() { return this.zoomLevel; }
    getSizes() { return { width: this.width, height: this.height, realZoom: this.base * this.zoomLevel, viewBox: this.viewBox }; }
    center() {
        const { realZoom } = this.getSizes();
        this.panValue = { x: (this.width - 1000 * realZoom) / 2, y: (this.height - 200 * realZoom) / 2 };
    }
    pan(value) { this.panValue = value; }
    getPan() { return this.panValue; }
    /** Borde izquierdo y derecho del dibujo en pantalla. Se deja un margen de 12 px. */
    get edges() {
        const { realZoom } = this.getSizes();
        return [this.panValue.x, this.panValue.x + 1000 * realZoom].map(Math.round);
    }
}

test("ajustar a la vista descuenta el panel y no esconde nodos debajo", () => {
    const panZoom = new ArithmeticPanZoom(1310, 800);
    const viewport = new DiagramViewportController(panZoom, {}, () => []);

    viewport.fitAll();
    assert.deepEqual(panZoom.edges, [12, 1298]);

    viewport.setInsets(() => ({ left: 310 }));
    assert.deepEqual(panZoom.edges, [12, 1298], "Abrir el panel no mueve el diagrama.");
    viewport.fitAll();
    assert.deepEqual(panZoom.edges, [322, 1298]);
    viewport.fitReadable();
    assert.deepEqual(panZoom.edges, [322, 1298]);

    // Un nodo enfocado queda en el centro de la parte libre.
    viewport.centerNode({ x: 100, y: 50, width: 100, height: 50 });
    assert.equal(panZoom.getPan().x + 150 * panZoom.getSizes().realZoom, 810);

    viewport.setInsets(() => ({ left: 0 }));
    viewport.fitAll();
    assert.deepEqual(panZoom.edges, [12, 1298]);
});

test("en un lienzo muy pequeño el panel nunca descuenta más de la mitad", () => {
    const panZoom = new ArithmeticPanZoom(400, 800);
    const viewport = new DiagramViewportController(panZoom, {}, () => []);

    viewport.setInsets(() => ({ left: 310 }));
    viewport.fitAll();
    assert.deepEqual(panZoom.edges, [212, 388]);
});

// Componentes -------------------------------------------------------------------------------

/** Renderiza los componentes reales a HTML, como los vería el navegador. */
async function loadComponents() {
    const { outputFiles } = await build({
        stdin: {
            contents: `
                import { createElement } from "react";
                import { renderToStaticMarkup } from "react-dom/server";
                import Panel from "./includes/DiagramIncludesPanel.jsx";
                import Trail from "./includes/DiagramTrail.jsx";
                import Diagnostics from "./preview/DiagramDiagnostics.jsx";
                const render = type => props => renderToStaticMarkup(createElement(type, props));
                export const panel = render(Panel), trail = render(Trail), diagnostics = render(Diagnostics);
            `,
            resolveDir: fileURLToPath(new URL("../frontend/src", import.meta.url)),
            loader: "js"
        },
        bundle: true,
        format: "cjs",
        platform: "node",
        jsx: "automatic",
        write: false,
        logLevel: "silent",
        define: { "process.env.NODE_ENV": "\"production\"" }
    });
    const module = { exports: {} };

    new Function("module", "exports", "require", outputFiles[0].text)(
        module, module.exports, (await import("node:module")).createRequire(import.meta.url)
    );

    return module.exports;
}

const components = await loadComponents();

test("el panel lista cada archivo con su ruta, su estado y sus botones", () => {
    const html = components.panel({
        open: true,
        includes: [include(0, "./lib/util.clrs"), include(1, "./falta.clrs", "missing", "No se encontró el archivo «./falta.clrs».")]
    });

    assert.match(html, /<aside[^>]*aria-label="Inclusiones"/u);
    assert.match(html, /<button[^>]*aria-label="Incluir una biblioteca o un archivo"/u);
    assert.match(html, /title="\.\/lib\/util\.clrs"[^>]*>.*?<strong>util\.clrs<\/strong><\/span>/u, "Sin indicador si está bien.");
    assert.match(html, /title="No se encontró el archivo «\.\/falta\.clrs»\."[^>]*>No existe</u);
    assert.match(html, /aria-label="Quitar falta\.clrs"/u);
    assert.match(html, /<button[^>]*title="Ocultar las inclusiones" aria-label="Ocultar las inclusiones" aria-expanded="true"[^>]*><svg/u);
    assert.doesNotMatch(html, />Ocultar</u, "El botón es un icono.");
});

test("sin inclusiones el panel lo dice y conserva el botón para agregar", () => {
    const html = components.panel({ open: true, includes: [] });

    assert.match(html, /Este archivo no incluye bibliotecas ni otros archivos/u);
    assert.match(html, /aria-label="Incluir una biblioteca o un archivo"/u);
});

test("plegado queda una pastilla con el total y un aviso si algo falla", () => {
    const pill = includes => components.panel({ open: false, includes });

    assert.match(pill([include(0, "./a.clrs"), include(1, "./b.clrs")]), /^<button[^>]*aria-expanded="false"[^>]*><span>Inclusiones \(2\)<\/span><\/button>$/u);
    assert.match(pill([include(0, "./a.clrs", "error", "x")]), /aria-label="Con problemas"/u);
    // Con errores de sintaxis no se sabe si la inclusión está mal.
    assert.doesNotMatch(pill([include(0, "./a.clrs", "unchecked")]), /Con problemas/u);
});

test("la ruta de migas solo aparece si hay por dónde volver", () => {
    const entry = (step, name) => ({ step, name, path: `lib/${name}` });

    assert.equal(components.trail({ trail: [] }), "");
    assert.equal(components.trail({ trail: [entry(0, "main.clrs")] }), "");

    const html = components.trail({ trail: [entry(0, "main.clrs"), entry(1, "util.clrs")] });

    assert.match(html, /<button[^>]*title="Volver a lib\/main\.clrs"[^>]*>main\.clrs<\/button>/u);
    assert.match(html, /<span aria-current="page"[^>]*>util\.clrs<\/span>/u);
});

test("el diagrama muestra el error real y su tipo, no un error interno", () => {
    const location = { startLine: 2, startColumn: 9, endLine: 2, endColumn: 9 };
    const syntax = { code: "CLRS_LEXICAL_ERROR", phase: "lexer", message: "Carácter no reconocido: «$».", location };
    const missing = path => ({ code: "CLRS_INCLUDE_NOT_FOUND", phase: "link", message: `No se encontró el archivo «${path}».`, location });
    const html = components.diagnostics({
        status: "error", errors: [syntax], semanticDiagnostics: [missing("./a.clrs"), missing("./b.clrs")]
    });

    assert.match(html, /\[Error léxico\] Carácter no reconocido: «\$»\.\nLínea 2, columna 9/u);
    assert.match(html, /\[Error de inclusión\] No se encontró el archivo «\.\/a\.clrs»/u);
    assert.match(html, /«\.\/b\.clrs»/u);
    assert.doesNotMatch(html, /Error interno/u);
    assert.equal(formatDiagnostic({ message: "No disponible." }, "Error de diagrama"), "[Error de diagrama] No disponible.");
});
