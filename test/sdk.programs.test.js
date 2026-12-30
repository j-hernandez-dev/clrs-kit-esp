import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import nodeTest from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { LanguageServer } from "../extension/language/LanguageServer.js";
import { SdkProgramReader } from "../extension/language/SdkProgramReader.js";
import { nameProgram, RANDOM_FAMILIES } from "../scripts/sdk/RandomCases.mjs";
import { uriOf } from "../scripts/sdk/EditorReference.mjs";
import { createReferenceReader, createSdkReader, describeViews } from "../scripts/sdk/ProgramViews.mjs";
import { findDifference } from "../scripts/sdk/ResultComparison.mjs";
import { complexityReportBuilder } from "../src/api/host/analysis.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { isDocumentAnalysisCancelled } from "../src/api/host/language.js";
import { openLanguageServer, SDK, WITHOUT_SDK } from "./support/InstalledSdk.js";
import { createAnalysisService, readTree } from "./support/ProgramReader.js";

/**
 * Los programas leídos por CLRS SDK. Con ellos, los diagramas, los informes, el costo y los requisitos deben ser los mismos que con
 * el compilador en JavaScript, que es el que usan las demás pruebas.
 *
 * `scripts/sdk/compare-views.mjs` hace lo mismo con todos los programas que se quiera.
 */

const test = (name, run) => nodeTest(name, { skip: WITHOUT_SDK }, run);
const CASES = fileURLToPath(new URL("../sdk/pruebas/casos/", import.meta.url));
/** Los nombres de JavaScript ya no existen, y los temas son otros. */
const CHANGED = /Tema\(|\b(?:__proto__|Array|Math|Object|Number|String|console|process|undefined|Date|JSON|Map|Set|Symbol)\b/u;

/** Unos cuantos programas de cada grupo, repartidos por todo él. */
const readCases = (count, accepts) => readdirSync(CASES).filter(name => name.endsWith(".jsonl")).flatMap(name => {
    const cases = readFileSync(path.join(CASES, name), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))
        .filter(item => accepts(item) && !Object.values(item.files).some(text => CHANGED.test(text)));
    const step = Math.max(1, Math.floor(cases.length / count));

    return cases.filter((_, index) => index % step === 0).slice(0, count);
});

test("los diagramas, los informes y los requisitos son los mismos con los dos compiladores", async () => {
    const connection = await openLanguageServer();
    const reader = createSdkReader(connection);
    const families = Object.values(RANDOM_FAMILIES);
    const written = families.flatMap((create, index) => [index, index + 1000].map(seed => {
        const source = create(seed);

        return { id: `al azar ${seed}`, files: { [`/p/${nameProgram(source)}`]: source } };
    }));

    for (const { id, files } of [...readCases(8, ({ fragment }) => fragment !== true), ...written]) {
        const uris = Object.keys(files).map(uriOf);

        // No están en el disco: como si estuvieran abiertos en el editor.
        for (const [name, text] of Object.entries(files)) {
            connection.notify("textDocument/didOpen", { textDocument: { uri: uriOf(name), languageId: "clrs-es", version: 1, text } });
        }

        const [expected, actual] = [
            await describeViews(files, createReferenceReader(files)), await describeViews(files, reader)
        ].map(({ views }) => JSON.stringify(views));

        assert.deepEqual(findDifference(expected, actual), null, id);
        for (const uri of uris) { connection.notify("textDocument/didClose", { textDocument: { uri } }); }
    }
});

test("una parte de un programa se lee igual, y lo que no se puede leer dice por qué", async () => {
    const reader = createSdkReader(await openLanguageServer());
    const fragments = readCases(40, ({ fragment }) => fragment === true).map(({ files }) => Object.values(files)[0]);

    assert.ok(fragments.length > 20);
    for (const source of [...fragments, "", " \n", "    x = 1\n  y = 2", "si x >\n"]) {
        for (const isFragment of [true, false]) {
            const expected = readTree(source, { isFragment });
            const { ast, problems } = await reader.readTree(source, { isFragment });

            assert.equal(JSON.stringify(ast), JSON.stringify(expected.ast), source);
            assert.deepEqual(problems.map(({ code, message, location }) => ({ code, message, location })),
                expected.problems.map(({ code, message, location }) => ({ code, message, location })), source);
        }
    }
});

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
    const compilation = new CompilationService();
    const service = createAnalysisService({
        languageDiagnosticsService: reader, analyzeCost: (ast, { semanticModel }) => compilation.analyzeCostAST(ast, semanticModel)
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
