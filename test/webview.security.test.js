import test from "node:test";
import assert from "node:assert/strict";

import {
    createWebviewContentSecurityPolicy
} from "../extension/commands/webview/WebViewContent.js";

const webview = Object.freeze({
    cspSource: "vscode-webview://security-test"
});

test("sólo el diagrama permite workers blob sin ampliar permisos de scripts ni de conexión", () => {
    const policy =
        createWebviewContentSecurityPolicy(
            webview
        );

    assert.match(policy, /worker-src blob:;/u);
    assert.match(policy, /script-src vscode-webview:\/\/security-test;/u);
    assert.match(
        policy,
        /img-src vscode-webview:\/\/security-test data: blob:/u
    );
    assert.match(
        policy,
        /connect-src vscode-webview:\/\/security-test/u
    );
    assert.doesNotMatch(
        policy,
        /https?:/u
    );
});

test("el informe no admite conexión ni imágenes de URL de datos", () => {
    const policy = createWebviewContentSecurityPolicy(webview, { mode: "complexity-report" });
    assert.match(policy, /worker-src 'none';/u);
    assert.match(policy, /connect-src 'none'/u);
    assert.doesNotMatch(policy, /(?:image|img)-src [^;]*(?:data:|blob:)/u);
    assert.throws(() => createWebviewContentSecurityPolicy(webview, { mode: "otro" }), /Modo de webview/u);
    assert.throws(() => createWebviewContentSecurityPolicy(webview, { mode: "broker95" }), /Modo de webview/u);
});

test("la CSP admite la lista de recursos que devuelve VS Code sin aceptar directivas adicionales", () => {
    const source = "'self' https://*.vscode-cdn.net";
    const policy = createWebviewContentSecurityPolicy({ cspSource: source });
    assert.match(policy, /script-src 'self' https:\/\/\*\.vscode-cdn\.net;/u);
    assert.throws(() => createWebviewContentSecurityPolicy({ cspSource: `${source}; script-src 'unsafe-inline'` }), /CSP source/u);
    assert.throws(() => createWebviewContentSecurityPolicy({ cspSource: `${source} 'unsafe-inline'` }), /CSP source/u);
});
