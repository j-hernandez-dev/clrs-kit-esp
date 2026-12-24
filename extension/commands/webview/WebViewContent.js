import fs from "fs";
import { WebviewMode } from "../../../src/api/shared/webview.js";

/**
 * Carga el index.html generado por Vite
 * y adapta sus recursos para WebView.
 *
 * @param {vscode.Webview} webview
 * @param {vscode.Uri} extensionUri
 * @returns {string}
 */
export function loadWebviewHtml(
    webview,
    extensionUri,
    vscodeApi,
    options = {}
) {
    const build = () =>
        buildWebviewHtml(
            webview,
            extensionUri,
            vscodeApi,
            options
        );
    const monitor =
        options.performanceMonitor;

    return typeof monitor?.measure ===
        "function"
        ? monitor.measure(
            `webview.html.${options.mode ?? "diagram"}`,
            build
        )
        : build();
}

function buildWebviewHtml(
    webview,
    extensionUri,
    vscodeApi,
    options
) {
    const vscode = vscodeApi;

    //--------------------------------------------------
    // Ruta del build
    //--------------------------------------------------

    const distPath = vscode.Uri.joinPath(
        extensionUri,
        "frontend",
        "dist"
    );

    //--------------------------------------------------
    // Leer index.html
    //--------------------------------------------------

    const indexPath = vscode.Uri.joinPath(
        distPath,
        "index.html"
    );

    let html = fs.readFileSync(
        indexPath.fsPath,
        "utf8"
    );

    //--------------------------------------------------
    // Convertir rutas assets
    //--------------------------------------------------

    html = html.replace(

        /(src|href)="(\.?\/?assets\/[^"]+)"/g,

        (_, attr, assetPath) => {

            const file = assetPath.replace(/^\.?\//, "");

            const uri = webview.asWebviewUri(

                vscode.Uri.joinPath(

                    distPath,

                    file

                )

            );

            return `${attr}="${uri}"`;

        }

    );

    const csp =
        createWebviewContentSecurityPolicy(
            webview,
            options
        );
    const mode = options.mode ?? WebviewMode.DIAGRAM;
    // La CSP debe estar delante de todos los recursos del build.
    if (!/<head(?:\s[^>]*)?>/iu.test(html)) { throw new Error("El build no contiene el encabezado del webview."); }
    return html.replace(/<head(?:\s[^>]*)?>/iu, head => head +
        `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttribute(csp)}">` +
        '<meta name="referrer" content="no-referrer">' +
        `<meta name="clrs-webview-mode" content="${mode}">`);
}

export function createWebviewContentSecurityPolicy(
    webview,
    options = {}
) {
    // VS Code puede devolver varias expresiones (por ejemplo 'self' y su
    // CDN de recursos). No se admiten directivas ni keywords de ejecución.
    const sources = String(webview?.cspSource ?? "").trim().split(/\s+/u);
    const validSource = /^(?:'self'|file:|(?:https?|vscode-webview):\/\/(?:\*\.)?(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d+)?(?:\/[^\s,;'"<>\u0000-\u001f]*)?)$/iu;
    if (!sources.every(source => validSource.test(source))) {
        throw new TypeError(
            "A Webview CSP source is required."
        );
    }
    const source = sources.join(" ");

    const mode = options.mode ?? WebviewMode.DIAGRAM;
    if (!Object.values(WebviewMode).includes(mode)) { throw new TypeError("Modo de webview no admitido."); }
    const diagram = mode === WebviewMode.DIAGRAM;
    const imageSources = diagram ? `${source} data: blob:` : source;
    const connectionSources = diagram ? source : "'none'";

    return [
        "default-src 'none'",
        "base-uri 'none'",
        "object-src 'none'",
        "frame-src 'none'",
        "child-src 'none'",
        diagram ? "worker-src blob:" : "worker-src 'none'",
        "media-src 'none'",
        "manifest-src 'none'",
        "form-action 'none'",
        `img-src ${imageSources}`,
        `font-src ${source}`,
        `style-src ${source}`,
        `style-src-elem ${source}`,
        "style-src-attr 'unsafe-inline'",
        `script-src ${source}`,
        "script-src-attr 'none'",
        `connect-src ${connectionSources}`
    ].join("; ");
}

function escapeHtmlAttribute(value) {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
}
