import { after } from "node:test";

import { LanguageConnection } from "../../extension/sdk/LanguageConnection.js";
import { SDK } from "./InstalledSdk.js";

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
