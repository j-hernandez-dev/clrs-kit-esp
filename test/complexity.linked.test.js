import test from "node:test";
import assert from "node:assert/strict";

import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { CLRSCodeLensProvider } from "../extension/providers/CodeLensProvider.js";
import { ComplexityReportDocumentSession } from "../extension/adapters/VSCodeComplexityReportHost.js";

/**
 * Bloque 9 de `incluir`: el costo se analiza sobre el programa enlazado, el
 * informe nombra el archivo de cada función y el visualizador de costos solo
 * dibuja las líneas del documento.
 */

const LIB = [
    "Suma(A, n)",
    "    total = 0",
    "    para i = 1 hasta n",
    "        total = total + A[i]",
    "    retornar total"
].join("\n");

const MAIN = [
    "incluir \"./lib.clrs\"",
    "Doble(A, n)",
    "    retornar Suma(A, n) * 2",
    "escribir Doble([1, 2], 2)"
].join("\n");

const compilation = new CompilationService();

function analyze(text = MAIN, files = { "/p/lib.clrs": LIB }) {
    const service = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService({
            sourceResolver: new MemorySourceResolver(files)
        }),
        analyzeCost: (ast, snapshot) => compilation.analyzeCostAST(ast, snapshot.semanticModel)
    });
    const snapshot = service.analyzeDocument({ uri: "file:///p/main.clrs", version: 1, getText: () => text });

    assert.equal(snapshot.ok, true, JSON.stringify(snapshot.diagnostics));

    return snapshot;
}

function buildReport(snapshot) {
    const linked = snapshot.linked;

    return new ComplexityReportBuilder().build(snapshot.getCostAnalysisResult().value, {
        uri: "file:///p/main.clrs",
        fileName: "main.clrs",
        version: 1,
        ...(linked == null ? {} : {
            rootSourceId: linked.rootId,
            sourceName: sourceId => linked.sourceName(sourceId)
        })
    });
}

// Análisis ----------------------------------------------------------------------

test("el costo se propaga desde las funciones de un archivo incluido", () => {
    const report = buildReport(analyze());

    assert.deepEqual(
        report.functions.map(item => [item.name, item.file, item.worst.bounds.upper.notation]),
        [["Suma", "lib.clrs", "O(n)"], ["Doble", null, "O(n)"]]
    );
    assert.equal(report.functions[0].location.sourceId, "/p/lib.clrs");
});

test("sin el archivo incluido, Doble no conocería el costo de Suma", () => {
    // El mismo documento, analizado sin enlazar: Suma es desconocida.
    const plain = compilation.analyzeCostAST(analyze().ast);

    assert.notEqual(plain, null);
    assert.equal(
        plain.statementsCost.filter(node => node.type === "FunctionDeclaration").length,
        1
    );
});

test("el visualizador de costos solo dibuja las líneas del documento", () => {
    const snapshot = analyze();
    const full = snapshot.getCostAnalysisResult().value;
    const local = snapshot.getDocumentCostAnalysisResult().value;
    const fullLines = presentCostLines(full);
    const localLines = presentCostLines(local);

    assert.deepEqual(
        local.statementsCost.map(node => [node.type, node.location.startLine]),
        [["FunctionDeclaration", 2], ["WriteStatement", 4]]
    );
    assert.ok(full.statementsCost.length > local.statementsCost.length);
    // Las mismas explicaciones del documento, sin las líneas de lib.clrs.
    assert.deepEqual(
        localLines.map(line => [line.line, line.text]),
        fullLines.slice(-localLines.length).map(line => [line.line, line.text])
    );
    assert.equal(snapshot.getDocumentCostAnalysisResult(), snapshot.getDocumentCostAnalysisResult());
});

test("con varios archivos, cada línea también explica por qué no se conoce su costo", () => {
    const lines = presentCostLines(analyze(`incluir "./lib.clrs"
Contar(A)
    para i = 1 hasta A[0]
        escribir i
`).getDocumentCostAnalysisResult().value);

    assert.deepEqual(lines.map(({ line, text }) => [line, text]),
        [[1, "? ITERATION_VALUE_UNRESOLVED"], [2, "? ITERATION_VALUE_UNRESOLVED"], [3, "c"]]);
    for (const { hover } of lines.slice(0, 2)) {
        assert.match(hover, /No se pudieron resolver los valores inicial y límite del ciclo\./u);
    }
});

test("la estructura y sus métodos pueden estar en otro archivo", () => {
    const text = `incluir "./vector.clrs"
Pila
    tope: Entero32
Pila.Mostrar()
    escribir este.tope
F(p)
    p.Mostrar()
G(v, u)
    u.cantidad = 5
    v.Mostrar()
H(v)
    para i = 1 hasta v.cantidad
        escribir i
`;
    const snapshot = analyze(text, {
        "/p/vector.clrs": `incluir "clrs.lib.mem"
Vector
    cantidad: Entero32
Vector.Mostrar()
    para i = 1 hasta este.cantidad
        escribir i
`
    });
    const report = buildReport(snapshot);
    const lines = presentCostLines(snapshot.getDocumentCostAnalysisResult().value);
    const hoverOf = code => lines.find(({ line }) => text.split("\n")[line].trim() === code).hover;

    assert.deepEqual(report.functions.map(({ name, file, worst }) => [name, file, worst.conclusion.notation]), [
        ["Vector.Mostrar", "vector.clrs", "Θ(este.cantidad)"], ["Pila.Mostrar", null, "Θ(1)"],
        ["F", null, "O(p.cantidad)"], ["G", null, "No determinado"], ["H", null, "Θ(v.cantidad)"]
    ]);
    assert.match(hoverOf("p.Mostrar()"), /`Mostrar, según la estructura`/u);
    assert.match(hoverOf("G(v, u)"), /El costo depende de «v\.cantidad», un dato de la memoria que otro puntero u otra función pueden cambiar\./u);
});

test("sin cabecera, el costo del documento es el mismo resultado", () => {
    const snapshot = analyze("Doble(n)\n    retornar n * 2\nescribir Doble(2)");

    assert.equal(snapshot.getDocumentCostAnalysisResult(), snapshot.getCostAnalysisResult());
    assert.deepEqual(buildReport(snapshot).functions.map(item => item.file), [null]);
});

// Vista del informe ------------------------------------------------------------------

test("el informe y la navegación a otro archivo cruzan el protocolo de la vista", () => {
    const report = buildReport(analyze());
    const decode = (direction, payload) => decodeVisualizationMessage(
        "complexity-report",
        direction,
        JSON.parse(JSON.stringify(createVisualizationMessage("complexity-report", direction, payload)))
    );

    assert.doesNotThrow(() => decode("host_to_webview", {
        type: "complexity-report", report, selectedFunctionId: null, documentVersion: 1
    }));
    assert.equal(
        decode("webview_to_host", { type: "navigate", location: report.functions[0].location, documentVersion: 1 })
            .location.sourceId,
        "/p/lib.clrs"
    );
    assert.throws(() => decode("webview_to_host", {
        type: "navigate", location: { startLine: 1, startColumn: 1, sourceId: 7 }, documentVersion: 1
    }));
    assert.throws(() => decode("webview_to_host", {
        type: "navigate", location: { startLine: 1, startColumn: 1, otro: "x" }, documentVersion: 1
    }));
});

function fakeVSCode(opened) {
    const editor = { viewColumn: 2, selection: null, revealed: null, revealRange(range) { this.revealed = range; } };
    const document = path => ({
        uri: { scheme: "file", fsPath: path, toString: () => "file://" + path },
        fileName: path,
        validateRange: range => range
    });

    return {
        editor,
        document,
        api: {
            Range: class {
                constructor(startLine, startCharacter, endLine, endCharacter) {
                    this.start = { line: startLine, character: startCharacter };
                    this.end = { line: endLine, character: endCharacter };
                }
            },
            Selection: class {
                constructor(anchor, active) {
                    Object.assign(this, { anchor, active });
                }
            },
            TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
            Uri: { file: path => ({ scheme: "file", fsPath: path }) },
            workspace: {
                async openTextDocument(uri) {
                    opened.push(uri.fsPath);
                    return document(uri.fsPath);
                }
            },
            window: {
                async showTextDocument(target) {
                    editor.shown = target.uri.fsPath;
                    return editor;
                }
            }
        }
    };
}

test("revelar una función incluida abre su archivo y deja el informe en su documento", async () => {
    const opened = [];
    const fake = fakeVSCode(opened);
    const session = new ComplexityReportDocumentSession(fake.api, {
        document: fake.document("C:\\p\\main.clrs"),
        viewColumn: 2
    });

    assert.equal(await session.revealLocation({ startLine: 3, startColumn: 5, sourceId: "C:/p/lib.clrs" }), true);
    assert.deepEqual(opened, ["C:/p/lib.clrs"]);
    assert.equal(fake.editor.shown, "C:/p/lib.clrs");
    assert.deepEqual(fake.editor.revealed.start, { line: 2, character: 4 });
    assert.equal(session.document.uri.fsPath, "C:\\p\\main.clrs");

    // Una ubicación del propio documento no abre otro archivo.
    await session.revealLocation({ startLine: 1, startColumn: 1, sourceId: "c:/P/main.clrs" });
    assert.deepEqual(opened, ["C:/p/lib.clrs"]);
    assert.equal(fake.editor.shown, "C:\\p\\main.clrs");
});

// Visualizador ------------------------------------------------------------------------

test("las lentes de costo solo marcan las funciones del documento", async () => {
    const snapshot = analyze();
    const provider = new CLRSCodeLensProvider({
        documentAnalysisService: { analyzeDocumentAsync: async () => snapshot, onDidInvalidate: () => ({ dispose() {} }) },
        vscodeApi: {
            EventEmitter: class {
                constructor() {
                    this.event = () => ({ dispose() {} });
                }
                fire() {}
                dispose() {}
            },
            CodeLens: class {
                constructor(range, command) {
                    Object.assign(this, { range, command });
                }
            },
            Range: class {
                constructor(line) {
                    this.line = line;
                }
            }
        },
        viewState: { showCost: true },
        languageId: "clrs-es"
    });
    const lenses = await provider.provideCodeLenses({ languageId: "clrs-es" });

    assert.deepEqual(
        lenses.map(lens => [lens.range.line, lens.command.arguments[0].functionId]),
        [[1, "TDoble"]]
    );
});
