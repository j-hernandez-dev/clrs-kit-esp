import test from "node:test";
import assert from "node:assert/strict";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { isolateShadowedFunctions, shadowedLibraryFunctions } from "../src/complex/LibraryShadowing.js";
import { SHADOWED_NAME_MARK } from "../src/complex/algebra/ShadowedNameMark.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticSeverity, LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { SemanticCallDiagnosticCode, SemanticCallDiagnosticsService } from "../src/language/diagnostics/SemanticCallDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { SemanticTokenModifier, SemanticTokenService } from "../src/language/intelligence/SemanticTokenService.js";

function costReport(lines) {
    return new CostAnalysisVisitor().costAnalysis(parseSource(lines.join("\n")).ast);
}

function orders(lines) {
    const { functions } = complexityReportBuilder.build(costReport(lines));
    return Object.fromEntries(functions.map(item =>
        [item.name, [item.best.conclusion?.notation, item.worst.conclusion?.notation]]));
}

function snapshot(lines) {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost() { return null; }
    }).analyzeDocument({
        uri: { toString: () => "file:///ocultamiento.clrs" },
        version: 1,
        languageId: "clrs-es",
        getText: () => lines.join("\n")
    });
}

const LOOP = [
    "RECORRE(A[])",
    "    para i = 0 hasta Longitud(A) - 1",
    "        escribir i"
];

test("una Longitud propia fija las vueltas por su cuerpo y no por la biblioteca", () => {
    assert.deepEqual(orders(LOOP).RECORRE, ["Θ(n)", "Θ(n)"]);
    assert.deepEqual(orders([...LOOP, "Longitud(A[])", "    retornar 5"]).RECORRE, ["Θ(1)", "Θ(1)"]);
});

test("el costo y los efectos de una función propia son los de su cuerpo", () => {
    const copies = [
        "REPITE(A[])",
        "    para i = 0 hasta Longitud(A) - 1",
        "        B = Copiar(A)"
    ];
    assert.deepEqual(orders(copies).REPITE, ["Θ(n^2)", "Θ(n^2)"]);
    assert.deepEqual(orders([...copies, "Copiar(A[])", "    retornar A"]).REPITE, ["Θ(n)", "Θ(n)"]);

    // La Agregar incorporada alarga el arreglo dentro del ciclo; la propia no
    // lo modifica, así que el límite del ciclo sigue siendo estable.
    const growth = [
        "LLENA(A[])",
        "    para i = 0 hasta Longitud(A) - 1",
        "        Agregar(A, i)"
    ];
    assert.notDeepEqual(orders(growth).LLENA, ["Θ(n)", "Θ(n)"]);
    assert.deepEqual(orders([...growth, "Agregar(A[], x)", "    retornar x"]).LLENA, ["Θ(n)", "Θ(n)"]);
});

test("el informe y el editor muestran el nombre escrito, sin la marca interna", () => {
    const lines = [...LOOP, "Longitud(A[])", "    retornar 5", "Principal()", "    RECORRE([1, 2])"];
    const report = costReport(lines);
    const built = complexityReportBuilder.build(report);
    const presented = presentCostLines(report);

    assert.equal(JSON.stringify(built).includes(SHADOWED_NAME_MARK), false);
    assert.equal(JSON.stringify(presented).includes(SHADOWED_NAME_MARK), false);
    assert.ok(built.functions.some(item => item.name === "Longitud" && item.id === "TLongitud"));
    assert.match(built.functions.find(item => item.name === "RECORRE").best.original.text, /TLongitud\(A\)/u);
});

test("sin colisiones el análisis usa el mismo programa", () => {
    const { ast } = parseSource(LOOP.join("\n"));
    assert.equal(isolateShadowedFunctions(ast), ast);
    assert.equal(shadowedLibraryFunctions(ast).size, 0);

    const shadowed = parseSource([...LOOP, "Longitud(A[])", "    retornar 5"].join("\n")).ast;
    const copy = isolateShadowedFunctions(shadowed);
    assert.notEqual(copy, shadowed);
    assert.equal(shadowed.statements[1].identifier.name, "Longitud", "El AST del documento no cambia.");
    assert.equal(copy.statements[1].identifier.name, "Longitud" + SHADOWED_NAME_MARK);
    assert.deepEqual(copy.statements[1].location, shadowed.statements[1].location);
});

test("una función que oculta otra de la biblioteca recibe una advertencia", () => {
    const diagnostics = new SemanticCallDiagnosticsService().diagnose(snapshot([
        "incluir \"clrs.lib.std\"",
        "incluir \"clrs.lib.gui\"",
        "Suma(A[])",
        "    retornar 0",
        "Mostrar(texto)",
        "    escribir texto",
        "SUMA(A[])",
        "    retornar 1",
        "Principal()",
        "    escribir Suma([1]), SUMA([2]), Longitud([3])",
        "    Mostrar(\"hola\")"
    ])).filter(item => item.code === SemanticCallDiagnosticCode.LIBRARY_FUNCTION_SHADOWED);

    assert.deepEqual(diagnostics.map(item => [item.data.functionName, item.data.library, item.location.startLine]), [
        ["Suma", "clrs.lib.std", 3],
        ["Mostrar", "clrs.lib.gui", 5]
    ]);
    assert.ok(diagnostics.every(item => item.severity === LanguageDiagnosticSeverity.WARNING));
    assert.equal(diagnostics[0].message,
        "La función «Suma» oculta la función del mismo nombre de «clrs.lib.std». " +
        "En este archivo y en los que lo incluyan, las llamadas a «Suma» usan tu función.");
    assert.match(diagnostics[1].message, /de «clrs\.lib\.gui»\./u);
});

test("las ayudas del editor describen la función del usuario", () => {
    const lines = [
        "incluir \"clrs.lib.std\"",
        "Maximo(a, b, c)",
        "    retornar a + b + c",
        "Principal()",
        "    x = Maximo(1, 2, 3) + Minimo(4, 5)"
    ];
    const sourceCode = lines.join("\n");
    const analysis = snapshot(lines);
    const service = new LanguageIntelligenceService();
    const hints = service.getInlayHints({
        sourceCode, snapshot: analysis, range: { start: { line: 5, column: 1 }, end: { line: 5, column: 80 } }
    });

    assert.deepEqual(hints.map(hint => [hint.functionName, hint.label]),
        [["Maximo", "a:"], ["Maximo", "b:"], ["Maximo", "c:"], ["Minimo", "a:"], ["Minimo", "b:"]]);
    assert.equal(service.getSignatureHelp({
        sourceCode: sourceCode + "\n    y = Maximo(1, ",
        snapshot: analysis,
        position: { line: 6, column: 19 }
    }).label, "Maximo(a, b, c)");

    const tokens = new SemanticTokenService().getDocumentTokens({ sourceCode, snapshot: analysis })
        .filter(token => token.location.startLine === 5 && /^(Maximo|Minimo)$/u.test(token.name));
    assert.deepEqual(tokens.map(token => [token.name, token.modifiers.includes(SemanticTokenModifier.DEFAULT_LIBRARY)]),
        [["Maximo", false], ["Minimo", true]]);
});
