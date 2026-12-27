import test from "node:test";
import assert from "node:assert/strict";

import {
    createWebviewContentSecurityPolicy
} from "../extension/commands/webview/WebViewContent.js";
import { WebviewMode } from "../src/api/shared/webview.js";

const webview = Object.freeze({
    cspSource: "vscode-webview://security-test"
});

test("ningún panel conecta, abre workers ni carga imágenes que no sean de la extensión", () => {
    for (const mode of Object.values(WebviewMode)) {
        const policy = createWebviewContentSecurityPolicy(webview, { mode });
        assert.match(policy, /worker-src 'none';/u);
        assert.match(policy, /connect-src 'none'/u);
        assert.match(policy, /script-src vscode-webview:\/\/security-test;/u);
        assert.match(policy, /img-src vscode-webview:\/\/security-test;/u);
        assert.doesNotMatch(policy, /https?:|data:|blob:|unsafe-eval/u);
    }
    assert.equal(createWebviewContentSecurityPolicy(webview), createWebviewContentSecurityPolicy(webview, { mode: "diagram" }));
    assert.throws(() => createWebviewContentSecurityPolicy(webview, { mode: "otro" }), /Modo de webview/u);
});

test("sólo el informe admite estilos en atributos, para sus fórmulas", () => {
    assert.match(createWebviewContentSecurityPolicy(webview, { mode: "requirements" }), /style-src-attr 'none';/u);
    assert.match(createWebviewContentSecurityPolicy(webview, { mode: "diagram" }), /style-src-attr 'none';/u);
    assert.match(createWebviewContentSecurityPolicy(webview, { mode: "complexity-report" }), /style-src-attr 'unsafe-inline';/u);
});

test("la CSP admite la lista de recursos que devuelve VS Code sin aceptar directivas adicionales", () => {
    const source = "'self' https://*.vscode-cdn.net";
    const policy = createWebviewContentSecurityPolicy({ cspSource: source });
    assert.match(policy, /script-src 'self' https:\/\/\*\.vscode-cdn\.net;/u);
    assert.throws(() => createWebviewContentSecurityPolicy({ cspSource: `${source}; script-src 'unsafe-inline'` }), /CSP source/u);
    assert.throws(() => createWebviewContentSecurityPolicy({ cspSource: `${source} 'unsafe-inline'` }), /CSP source/u);
});
