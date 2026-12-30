import path from "node:path";
import { after } from "node:test";

import { findTestSdk } from "../../scripts/architecture/vscode-test-profile.mjs";
import { LanguageConnection } from "../../extension/sdk/LanguageConnection.js";

/**
 * El CLRS SDK de verdad con el que se prueba: el de la carpeta que diga `CLRS_SDK` o, si no, el
 * compilado en `sdk/target`. Las pruebas que lo necesitan se saltan si no hay ninguno.
 */

const folder = findTestSdk();

/** @type {{ command: string, folder: string, version: string }|null} */
export const SDK = folder === "" ? null : Object.freeze({
    command: path.join(folder, process.platform === "win32" ? "clrs.exe" : "clrs"), folder, version: "4.0.0"
});

/** La opción `skip` de una prueba que lo necesita. */
export const WITHOUT_SDK = SDK == null ? "Necesita CLRS SDK: docs/extension/sdk.md#comprobarlo" : false;

const connections = [];

// Aquí, y no al abrirlos: dentro de una prueba, sería al terminar ella.
after(() => connections.forEach(connection => connection.dispose()));

/** Un `clrs lsp` para todo el archivo de pruebas. Se cierra al terminar. */
export async function openLanguageServer(listeners = {}) {
    const connection = new LanguageConnection(SDK.command, {
        folder: SDK.folder, onNotice() {}, onRequest() {}, onClose() {}, ...listeners
    });

    connections.push(connection);
    await connection.request("initialize", { capabilities: { textDocument: { completion: { completionItem: { snippetSupport: true } } } } });

    return connection;
}
