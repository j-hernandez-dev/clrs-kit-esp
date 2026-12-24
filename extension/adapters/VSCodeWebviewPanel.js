import {
    createVisualizationMessage, decodeVisualizationMessage, WebviewDirection, WebviewMode, WebviewProtocolError
} from "../../src/api/shared/webview.js";

const WINDOW_MS = 10_000;
const MAX_MESSAGES = 240;
const MAX_VISUALIZATION_REQUESTS_IN_FLIGHT = 12;

/** Un canal por panel real. El remitente se deriva del listener, nunca del JSON. */
export function createVSCodeWebviewPanel(vscode, loadWebviewHtml, {
    context, viewType, title, mode, clock = Date.now
}) {
    if (!Object.values(WebviewMode).includes(mode)) { throw new TypeError("Modo de webview no admitido."); }
    const panel = vscode.window.createWebviewPanel(viewType, title, vscode.ViewColumn.Beside, {
        enableScripts: true,
        enableCommandUris: false,
        retainContextWhenHidden: true,
        portMapping: [],
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "frontend", "dist")]
    });

    const disposables = new Set();
    const onDispose = new Set();
    let closed = false;
    let inFlight = 0;
    let windowStart = clock();
    let messages = 0;
    const close = () => {
        if (closed) { return; }
        closed = true;
        for (const resource of disposables) { resource.dispose(); }
        for (const listener of onDispose) { listener(); }
        disposables.clear();
        onDispose.clear();
    };
    disposables.add(panel.onDidDispose(close));

    try {
        panel.webview.html = loadWebviewHtml(panel.webview, context.extensionUri, mode);
    } catch (error) {
        close();
        panel.dispose();
        throw error;
    }

    const currentPort = Object.freeze({
        postMessage(message) {
            if (closed) { return false; }
            try {
                return panel.webview.postMessage(createVisualizationMessage(mode, WebviewDirection.RESPONSE, message));
            } catch (error) {
                if (!(error instanceof WebviewProtocolError)) { throw error; }
                // Sólo el tipo, nunca el contenido. Sin este aviso, una vista
                // que deja de recibir datos no se distingue de una sin datos.
                console.error(`La vista de CLRS no admite el mensaje «${String(message?.type).slice(0, 40)}».`);
                return false;
            }
        },
        onMessage(listener) {
            if (closed) { return { dispose() {} }; }
            const resource = panel.webview.onDidReceiveMessage(async raw => {
                if (closed) { return; }
                const now = clock();
                if (now - windowStart >= WINDOW_MS) { windowStart = now; messages = 0; }
                if (messages >= MAX_MESSAGES) { return; }
                messages += 1;
                if (inFlight >= MAX_VISUALIZATION_REQUESTS_IN_FLIGHT) { return; }
                let message;
                try {
                    message = decodeVisualizationMessage(mode, WebviewDirection.REQUEST, raw);
                } catch (error) {
                    if (error instanceof WebviewProtocolError) { return; }
                    throw error;
                }
                inFlight += 1;
                try { await listener(message, currentPort); }
                catch { console.error("No se pudo completar un mensaje del webview de CLRS."); }
                finally { inFlight -= 1; }
            });
            disposables.add(resource);
            return { dispose() { if (disposables.delete(resource)) { resource.dispose(); } } };
        },
        onDispose(listener) {
            if (!closed) { onDispose.add(listener); }
            return { dispose: () => onDispose.delete(listener) };
        },
        reveal() { if (!closed) { panel.reveal(panel.viewColumn, true); } },
        setTitle(value) { if (!closed) { panel.title = value; } },
        dispose() { if (!closed) { close(); panel.dispose(); } }
    });
    return currentPort;
}
