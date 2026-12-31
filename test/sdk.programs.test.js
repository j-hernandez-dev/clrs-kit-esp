import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { LanguageServer } from "../extension/language/LanguageServer.js";
import { SdkProgramReader } from "../extension/language/SdkProgramReader.js";
import { complexityReportBuilder } from "../src/api/host/analysis.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { DocumentAnalysisService, isDocumentAnalysisCancelled } from "../src/api/host/language.js";
import { SDK } from "./support/InstalledSdk.js";

/** Cómo lee los programas la extensión con el `clrs lsp` de la ventana: lo que cambia mientras se escribe y lo que pasa sin él. */

/** Un editor con los documentos indicados, y su `clrs lsp`. */
async function openEditor(t, documents, find = async () => SDK) {
    const none = () => ({ dispose() {} });
    const listeners = {};
    const listen = name => listener => { listeners[name] = listener; return { dispose() {} }; };
    const server = new LanguageServer({
        languageId: "clrs-es", logger: { error() {} },
        sdk: { find, explain() {}, onDidChange: none },
        vscodeApi: {
            Uri: { parse: text => text },
            RelativePattern: class {},
            window: { onDidChangeWindowState: none, setStatusBarMessage() {} },
            workspace: {
                textDocuments: documents, workspaceFolders: [], onDidChangeConfiguration: none, onDidChangeWorkspaceFolders: none,
                onDidOpenTextDocument: none, onDidChangeTextDocument: listen("change"), onDidSaveTextDocument: none,
                onDidCloseTextDocument: none, createFileSystemWatcher: () => ({ onDidCreate: none, onDidChange: none, onDidDelete: none, dispose() {} })
            }
        }
    });

    t.after(() => server.dispose());

    return {
        server, reader: new SdkProgramReader(server),
        type(document, text) {
            const lines = document.text.split("\n");
            const range = { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1).length } };

            document.text = text;
            document.version += 1;
            listeners.change({ document, contentChanges: [{ range, text }] });
        }
    };
}

const createDocument = (name, text) => ({
    uri: pathToFileURL(name).href, languageId: "clrs-es", version: 1, text, getText() { return this.text; }
});

function createFolder(t, files) {
    const folder = realpathSync(mkdtempSync(path.join(os.tmpdir(), "clrs-programas-")));

    t.after(() => rmSync(folder, { recursive: true, force: true }));
    for (const [name, text] of Object.entries(files)) { writeFileSync(path.join(folder, name), text); }

    return name => path.join(folder, name);
}

test("cada archivo usa su versión de una función, y un cambio en uno incluido se nota en quien lo incluye", async t => {
    const library = "incluir \"clrs.lib.std\"\nRecorrer(A[])\n    para i = 1 hasta Longitud(A)\n        escribir i";
    const main = "incluir \"./util.clrs\"\nLongitud(A[])\n    retornar 5";
    const at = createFolder(t, { "util.clrs": library, "main.clrs": main });
    const documents = [createDocument(at("main.clrs"), main), createDocument(at("util.clrs"), library)];
    const { server, reader, type } = await openEditor(t, documents);
    const service = new DocumentAnalysisService({
        programReader: reader, analyzeCost: (ast, { semanticModel }) => new CostAnalysisVisitor().costAnalysis(ast, { semanticModel })
    });
    const costs = async () => {
        let snapshot;

        try {
            snapshot = await service.analyzeDocumentAsync(documents[0]);
        } catch (error) {
            // Cambió un archivo mientras se analizaba: quien lo pidió lo vuelve a pedir.
            if (isDocumentAnalysisCancelled(error)) { return costs(); }
            throw error;
        }

        const cost = snapshot.getCostAnalysisResult();

        return cost.ok
            ? complexityReportBuilder.build(cost.value).functions.map(({ name, worst }) => `${name}: ${worst.conclusion.notation}`)
            : cost.errors[0].message;
    };
    let changed = Promise.withResolvers();

    server.onDidChangeProgram(uri => {
        service.invalidateDocuments([uri]);
        changed.resolve(uri);
    });
    // Se puede preguntar antes de que haya servidor.
    const first = costs();

    await server.start();
    assert.deepEqual(await first, ["Recorrer: Θ(n)", "Longitud: Θ(1)"]);

    // Sin guardar, y sin tocar el documento que lo incluye.
    changed = Promise.withResolvers();
    type(documents[1], library.replace("hasta Longitud(A)", "hasta 3"));
    assert.equal(await changed.promise, documents[0].uri);
    assert.deepEqual(await costs(), ["Recorrer: Θ(1)", "Longitud: Θ(1)"]);

    changed = Promise.withResolvers();
    type(documents[1], "x = ausente");
    await changed.promise;
    assert.match(await costs(), /En el archivo incluido «\.\/util\.clrs»: .*«ausente»/u);
});

test("sin un SDK que sirva, cada petición dice qué hacer", async t => {
    const problem = Object.assign(new Error("interno"), { code: "CLRS_SDK_NOT_FOUND", publicMessage: "Falta CLRS SDK." });
    const { server, reader } = await openEditor(t, [], async () => { throw problem; });

    await server.start();
    for (const ask of [
        () => reader.analyze("x = 1", { uri: "file:///p/a.clrs" }), () => reader.readTree("x = 1"), () => reader.readFunctions("x = 1"),
        () => reader.readWords("x = 1")
    ]) { await assert.rejects(ask(), error => error === problem); }
});
