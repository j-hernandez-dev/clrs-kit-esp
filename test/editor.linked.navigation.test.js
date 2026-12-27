import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { getSemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { getSemanticCallGraph } from "../src/semantic/SemanticCallGraph.js";
import { SemanticTokenService } from "../src/language/intelligence/SemanticTokenService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";
import { createVSCodeLocation } from "../extension/adapters/VSCodeLocations.js";
import { CLRSSymbolNavigationProvider } from "../extension/providers/SymbolNavigationProvider.js";
import { CLRSCallHierarchyProvider } from "../extension/providers/CallHierarchyProvider.js";
import { CLRSRenameProvider } from "../extension/providers/RenameProvider.js";
import { CLRSIncludePathProvider } from "../extension/providers/IncludePathProvider.js";

/**
 * Bloque 7 de `incluir`: la navegación y los servicios del editor cruzan
 * archivos, pero las posiciones, los tokens y el esquema son del documento.
 */

const LIB = [
    "base = 10",
    "Doble(x)",
    "    suma = x * 2",
    "    retornar suma",
    "si VERDAD",
    "    temporal = 1"
].join("\n");

const MAIN = [
    "incluir \"./lib.clrs\"",
    "Propia(n)",
    "    retornar Doble(n) + base",
    "escribir Propia(1)"
].join("\n");

function analyze(text = MAIN, files = { "/p/lib.clrs": LIB }) {
    const service = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({
            sourceResolver: new MemorySourceResolver(files)
        }),
        analyzeCost: () => null
    });
    const snapshot = service.analyzeDocument({ uri: "file:///p/main.clrs", version: 1, getText: () => text });

    assert.equal(snapshot.ok, true, JSON.stringify(snapshot.diagnostics));

    return snapshot;
}

// Índice ---------------------------------------------------------------------------

test("la definición de una función incluida está en su archivo", () => {
    const index = getSemanticNavigationIndex(analyze());

    assert.deepEqual(index.getDefinitionAt({ line: 3, column: 15 }).location, {
        startLine: 2, startColumn: 1, endLine: 2, endColumn: 5, sourceId: "/p/lib.clrs"
    });
});

test("las referencias abarcan todos los archivos en orden de ejecución", () => {
    const index = getSemanticNavigationIndex(analyze());

    assert.deepEqual(
        index.getReferencesAt({ line: 3, column: 15 }, { includeDefinition: true })
            .map(item => [item.location.sourceId, item.location.startLine]),
        [["/p/lib.clrs", 2], ["/p/main.clrs", 3]]
    );
});

test("las posiciones consultadas pertenecen al documento, aunque coincidan con otro archivo", () => {
    const index = getSemanticNavigationIndex(analyze());

    // Línea 6, columna 5 es «temporal» en lib.clrs; en el documento no hay nada.
    assert.equal(index.findOccurrence({ line: 6, column: 5 }), null);
    assert.ok(index.localOccurrences.every(item => item.location.sourceId === "/p/main.clrs"));
    assert.ok(index.occurrences.some(item => item.location.sourceId === "/p/lib.clrs"));
});

test("el esquema del documento muestra sus símbolos; el índice conoce todos", () => {
    const index = getSemanticNavigationIndex(analyze());

    assert.deepEqual(index.localDocumentSymbols.map(item => item.name), ["Propia"]);
    assert.deepEqual(index.documentSymbols.map(item => item.name), ["base", "Doble", "temporal", "Propia"]);
});

test("la definición de una variable incluida y reasignada es la del incluido", () => {
    const index = getSemanticNavigationIndex(analyze("incluir \"./lib.clrs\"\nbase = base + 1\nescribir base"));

    assert.equal(index.getDefinitionAt({ line: 3, column: 10 }).location.sourceId, "/p/lib.clrs");
});

test("los tokens semánticos son solo los del documento", () => {
    const tokens = new SemanticTokenService().getDocumentTokens({ sourceCode: MAIN, snapshot: analyze() });

    assert.deepEqual(
        tokens.map(item => `${item.name}@${item.location.startLine}`),
        ["Propia@2", "n@2", "Doble@3", "n@3", "base@3", "Propia@4"]
    );
});

// Inteligencia -----------------------------------------------------------------------

test("la ayuda de una función incluida nombra su archivo", () => {
    const snapshot = analyze();
    const intelligence = new LanguageIntelligenceService();
    const hover = intelligence.getHover({ sourceCode: MAIN, snapshot, position: { line: 3, column: 15 } });
    const signature = intelligence.getSignatureHelp({ sourceCode: MAIN, snapshot, position: { line: 3, column: 21 } });
    const own = intelligence.getHover({ sourceCode: MAIN, snapshot, position: { line: 4, column: 11 } });

    assert.equal(hover.documentation, "Función declarada en lib.clrs. Definición: lib.clrs, línea 2.");
    assert.equal(signature.signatures?.[0]?.documentation ?? signature.documentation, "Función declarada en lib.clrs.");
    assert.equal(own.documentation, "Función declarada en este documento. Definición: línea 2.");
});

test("el autocompletado ofrece lo incluido y no confunde líneas de otros archivos", () => {
    const text = MAIN + "\n\n\n    ";
    const labels = new LanguageIntelligenceService()
        .getCompletions({ sourceCode: text, snapshot: analyze(), position: { line: 7, column: 5 } })
        .filter(item => item.kind !== "keyword")
        .map(item => item.label);

    assert.ok(labels.includes("Doble"));
    assert.ok(labels.includes("base"));
    assert.ok(labels.includes("Propia"));
    // Los parámetros y locales de Doble, y la variable del bloque de lib.clrs,
    // no son visibles aquí aunque sus líneas coincidan con las del documento.
    for (const name of ["x", "suma", "temporal"]) {
        assert.equal(labels.includes(name), false, name);
    }
});

// Grafo de llamadas -------------------------------------------------------------------

test("el grafo de llamadas abarca los archivos y busca posiciones en el documento", () => {
    const graph = getSemanticCallGraph(analyze());

    assert.ok(graph.getVertex("Doble") != null);
    assert.equal(graph.getVertex("Doble").location.sourceId, "/p/lib.clrs");
    assert.equal(graph.findVertexAt({ line: 2, column: 2 }).name, "Propia");
    assert.equal(graph.findCallAt({ line: 3, column: 15 }).calleeName, "Doble");
    // Doble está en la línea 2 de lib.clrs: en el documento esa línea es Propia.
    assert.notEqual(graph.findVertexAt({ line: 2, column: 1 }).name, "Doble");
});

// Renombrado -----------------------------------------------------------------------------

test("un símbolo de un archivo incluido se renombra desde ese archivo", () => {
    const snapshot = analyze("incluir \"./lib.clrs\"\nbase = base + 1\nescribir Doble(base)");

    for (const position of [{ line: 3, column: 10 }, { line: 2, column: 1 }, { line: 3, column: 16 }]) {
        for (const operation of [
            () => new RenameService().prepareRename({ snapshot, position }),
            () => new RenameService().planRename({ snapshot, position, newName: "otro" })
        ]) {
            assert.throws(operation, error =>
                error.code === "CLRS_RENAME_FOREIGN_SYMBOL" &&
                /está declarado en lib\.clrs; renómbralo desde ese archivo\./u.test(error.message));
        }
    }
});

test("un símbolo propio se renombra solo en el documento y avisa si es global", () => {
    const snapshot = analyze();
    const global = new RenameService().planRename({ snapshot, position: { line: 2, column: 2 }, newName: "Mia" });
    const parameter = new RenameService().planRename({ snapshot, position: { line: 2, column: 8 }, newName: "valor" });

    assert.deepEqual(global.edits.map(edit => edit.location.startLine), [2, 4]);
    assert.equal(global.notice, "Se renombró «Propia» a «Mia» en este archivo. Si otros archivos lo incluyen, actualiza allí sus usos.");
    assert.deepEqual(parameter.edits.map(edit => edit.location.startLine), [2, 3]);
    assert.equal(parameter.notice, null);
});

test("el nuevo nombre no puede ser el de algo incluido", () => {
    assert.throws(
        () => new RenameService().planRename({ snapshot: analyze(), position: { line: 2, column: 2 }, newName: "Doble" }),
        error => error.code === "CLRS_RENAME_COLLISION"
    );
});

// Extensión --------------------------------------------------------------------------------

function createFakeVSCode(directories = {}) {
    class Range {
        constructor(startLine, startCharacter, endLine, endCharacter) {
            this.start = { line: startLine, character: startCharacter };
            this.end = { line: endLine, character: endCharacter };
        }
    }

    const record = name => class {
        constructor(...args) {
            this.args = args;
            this.type = name;
        }
    };
    const status = [];

    return {
        status,
        Range,
        Location: class {
            constructor(uri, range) {
                Object.assign(this, { uri, range });
            }
        },
        Uri: { file: path => ({ scheme: "file", fsPath: path, toString: () => "file://" + path }) },
        DocumentSymbol: record("symbol"),
        SymbolKind: { Function: 11, Variable: 12, TypeParameter: 25, Module: 1 },
        CallHierarchyItem: class {
            constructor(kind, name, detail, uri, range, selectionRange) {
                Object.assign(this, { kind, name, detail, uri, range, selectionRange });
            }
        },
        CallHierarchyIncomingCall: class {
            constructor(from, fromRanges) {
                Object.assign(this, { from, fromRanges });
            }
        },
        CallHierarchyOutgoingCall: class {
            constructor(to, fromRanges) {
                Object.assign(this, { to, fromRanges });
            }
        },
        WorkspaceEdit: class {
            constructor() {
                this.edits = [];
            }
            replace(uri, range, text) {
                this.edits.push({ uri, range, text });
            }
        },
        DocumentLink: class {
            constructor(range, target) {
                Object.assign(this, { range, target });
            }
        },
        CompletionItem: class {
            constructor(label, kind) {
                Object.assign(this, { label, kind });
            }
        },
        CompletionItemKind: { File: 16, Folder: 18, Module: 8 },
        MarkdownString: record("markdown"),
        FileType: { File: 1, Directory: 2 },
        window: { setStatusBarMessage: (text, time) => status.push([text, time]) },
        workspace: {
            fs: {
                async readDirectory(uri) {
                    const key = uri.fsPath.replaceAll("\\", "/").replace(/\/$/u, "");
                    const entries = directories[key];

                    if (entries == null) {
                        throw new Error("no existe");
                    }

                    return entries;
                }
            }
        }
    };
}

function vscodeDocument(path, text) {
    return {
        uri: { scheme: "file", fsPath: path, toString: () => "file:///" + path.replaceAll("\\", "/") },
        languageId: "clrs-es",
        version: 1,
        isClosed: false,
        getText: () => text,
        get lineCount() { return text.split("\n").length; },
        lineAt: line => ({ text: text.split("\n")[line] ?? "" }),
        positionAt(offset) {
            const before = text.slice(0, offset).split("\n");

            return { line: before.length - 1, character: before.at(-1).length };
        }
    };
}

function editorService() {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({
            sourceResolver: new MemorySourceResolver({ "C:/p/lib.clrs": LIB })
        }),
        analyzeCost: () => null
    });
}

test("una ubicación de otro archivo abre ese archivo en VS Code", () => {
    const vscode = createFakeVSCode();
    const document = vscodeDocument("C:\\p\\main.clrs", MAIN);
    const local = createVSCodeLocation(vscode, document, { startLine: 2, startColumn: 1, endLine: 2, endColumn: 6, sourceId: "c:/P/main.clrs" });
    const foreign = createVSCodeLocation(vscode, document, { startLine: 2, startColumn: 1, endLine: 2, endColumn: 5, sourceId: "C:/p/lib.clrs" });

    assert.equal(local.uri, document.uri);
    assert.equal(foreign.uri.fsPath, "C:/p/lib.clrs");
    assert.deepEqual([foreign.range.start, foreign.range.end], [{ line: 1, character: 0 }, { line: 1, character: 5 }]);
});

test("ir a la definición y buscar referencias cruzan archivos; el esquema es local", () => {
    const vscode = createFakeVSCode();
    const document = vscodeDocument("C:\\p\\main.clrs", MAIN);
    const provider = new CLRSSymbolNavigationProvider({
        vscodeApi: vscode,
        documentAnalysisService: editorService(),
        languageId: "clrs-es"
    });
    const definition = provider.provideDefinition(document, { line: 2, character: 14 });
    const references = provider.provideReferences(document, { line: 2, character: 14 }, { includeDeclaration: true });

    assert.equal(definition.uri.fsPath, "C:/p/lib.clrs");
    assert.deepEqual(references.map(item => item.uri.fsPath ?? "documento"), ["C:/p/lib.clrs", "C:\\p\\main.clrs"]);
    assert.deepEqual(provider.provideDocumentSymbols(document).map(item => item.args[0]), ["Propia"]);
});

test("la jerarquía de llamadas llega a la función incluida y sigue desde ella", () => {
    const vscode = createFakeVSCode();
    const document = vscodeDocument("C:\\p\\main.clrs", MAIN);
    const provider = new CLRSCallHierarchyProvider({
        vscodeApi: vscode,
        documentAnalysisService: editorService(),
        languageId: "clrs-es"
    });
    const item = provider.prepareCallHierarchy(document, { line: 1, character: 2 });
    const outgoing = provider.provideCallHierarchyOutgoingCalls(item);
    const doble = outgoing.find(call => call.to.name === "Doble");

    assert.equal(item.name, "Propia");
    assert.equal(doble.to.uri.fsPath, "C:/p/lib.clrs");
    assert.deepEqual(doble.fromRanges[0].start, { line: 2, character: 13 });

    // Desde el elemento del archivo incluido se puede seguir navegando.
    const incoming = provider.provideCallHierarchyIncomingCalls(doble.to);

    assert.deepEqual(incoming.map(call => call.from.name), ["Propia"]);
});

test("el proveedor de renombrado muestra el aviso en la barra de estado", () => {
    const vscode = createFakeVSCode();
    const document = vscodeDocument("C:\\p\\main.clrs", MAIN);
    const provider = new CLRSRenameProvider({
        vscodeApi: vscode,
        documentAnalysisService: editorService(),
        renameService: new RenameService(),
        languageId: "clrs-es"
    });
    const edit = provider.provideRenameEdits(document, { line: 1, character: 1 }, "Mia");

    assert.equal(edit.edits.length, 2);
    assert.match(vscode.status[0][0], /Si otros archivos lo incluyen/u);
    assert.throws(
        () => provider.provideRenameEdits(document, { line: 2, character: 14 }, "Triple"),
        /está declarado en lib\.clrs/u
    );
});

test("la ruta de incluir enlaza el archivo incluido, sin las comillas", () => {
    const vscode = createFakeVSCode();
    const provider = new CLRSIncludePathProvider({
        vscodeApi: vscode, sourceResolver: new MemorySourceResolver({ "C:/p/lib.clrs": LIB }), languageId: "clrs-es"
    });

    // También con un error de sintaxis más abajo.
    for (const rest of ["escribir 1", "escribir ("]) {
        const links = provider.provideDocumentLinks(vscodeDocument("C:\\p\\main.clrs",
            `incluir "./lib.clrs"\nincluir "./falta.clrs"\nincluir "clrs.lib.std"\n${rest}`));

        assert.equal(links.length, 1);
        assert.equal(links[0].target.fsPath, "C:/p/lib.clrs");
        assert.deepEqual([links[0].range.start, links[0].range.end], [{ line: 0, character: 9 }, { line: 0, character: 19 }]);
        assert.equal(links[0].tooltip, "Abrir lib.clrs");
    }
});

test("el autocompletado de rutas ofrece carpetas y archivos .clrs", async () => {
    // La carpeta «p» en la raíz del disco de este sistema.
    const folder = path.resolve("/p");
    const vscode = createFakeVSCode({
        [folder.replaceAll("\\", "/")]: [["lib.clrs", 1], ["main.clrs", 1], ["notas.txt", 1], ["comun", 2], ["Lista.CLRS", 1]],
        [path.join(folder, "comun").replaceAll("\\", "/")]: [["mat.clrs", 1]]
    });
    const provider = new CLRSIncludePathProvider({ vscodeApi: vscode, documentAnalysisService: editorService(), languageId: "clrs-es" });
    const complete = async text => {
        const document = vscodeDocument(path.join(folder, "main.clrs"), text);

        return (await provider.provideCompletionItems(document, { line: 0, character: text.length }))
            .map(item => [item.label, item.kind, item.range.start.character]);
    };

    assert.deepEqual(await complete("incluir \""), [
        ["./", 18, 9], ["../", 18, 9], ["clrs.lib.std", 8, 9], ["clrs.lib.gui", 8, 9], ["clrs.lib.tst", 8, 9], ["clrs.lib.mem", 8, 9]
    ]);
    assert.deepEqual(await complete("incluir \"./"), [["lib.clrs", 16, 11], ["comun/", 18, 11]]);
    assert.deepEqual(await complete("incluir \"./li"), [["lib.clrs", 16, 11]]);
    assert.deepEqual(await complete("incluir \"./comun/"), [["mat.clrs", 16, 17]]);

    // Con el cursor en una ruta ya escrita, la sugerencia sustituye esa parte.
    const replaced = async marked => {
        const character = marked.indexOf("|");
        const text = marked.replace("|", "");
        const items = await provider.provideCompletionItems(
            vscodeDocument(path.join(folder, "main.clrs"), text), { line: 0, character });

        return items.map(({ label, range }) => text.slice(0, range.start.character) + label + text.slice(range.end.character));
    };

    assert.deepEqual(await replaced("incluir \"./li|bro.clrs\""), ["incluir \"./lib.clrs\""]);
    assert.deepEqual(await replaced("incluir \"./c|osas/mat.clrs\""), ["incluir \"./comun/mat.clrs\""]);
    assert.deepEqual(await replaced("incluir \"clrs.lib.g|tk\""), ["incluir \"clrs.lib.gui\""]);
    assert.deepEqual(await complete("escribir \"./"), []);
    assert.deepEqual(await complete("incluir \"./nada/"), []);
});
