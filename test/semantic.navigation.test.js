import test from "node:test";
import assert from "node:assert/strict";

import {
    CompilationService
} from "../src/compiler/services/CompilationService.js";
import {
    DocumentAnalysisService
} from "../src/language/analysis/DocumentAnalysisService.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    getSemanticNavigationIndex,
    SemanticOccurrenceKind
} from "../src/semantic/SemanticNavigationIndex.js";
import {
    SemanticSymbolKind
} from "../src/semantic/SemanticSymbol.js";

const SOURCE = [
    "incluir \"clrs.lib.std\"",
    "dato = 1",
    "SUMA(a, b[])",
    "    total = a + b[0]",
    "    total = total + 1",
    "    retornar total",
    "Principal()",
    "    A[0] = 2",
    "    longitud = Longitud(A)",
    "    resultado = SUMA(dato, A)",
    "    escribir resultado"
].join("\n");

test("construye un esquema jerárquico con definiciones efectivas", () => {
    const { snapshot, index } =
        analyzeSource();

    assert.equal(snapshot.ok, true);
    assert.equal(
        getSemanticNavigationIndex(
            snapshot
        ),
        index
    );
    assert.deepEqual(
        index.documentSymbols.map(
            symbol => symbol.name
        ),
        ["dato", "SUMA", "Principal"]
    );

    const suma =
        index.documentSymbols[1];

    assert.equal(
        suma.kind,
        SemanticSymbolKind.FUNCTION
    );
    assert.equal(suma.detail, "(a, b[])");
    assert.deepEqual(
        suma.children.map(
            symbol => symbol.name
        ),
        ["a", "b", "total"]
    );
    assert.deepEqual(
        suma.children.map(
            symbol => symbol.kind
        ),
        [
            SemanticSymbolKind.PARAMETER,
            SemanticSymbolKind.PARAMETER,
            SemanticSymbolKind.VARIABLE
        ]
    );
    assert.equal(suma.location.startLine, 3);
    assert.equal(suma.location.endLine, 6);
    assert.equal(
        suma.selectionLocation
            .startColumn,
        1
    );

    const principal =
        index.documentSymbols[2];

    assert.deepEqual(
        principal.children.map(
            symbol => symbol.name
        ),
        ["A", "longitud", "resultado"]
    );
});

test("distingue definición, escrituras posteriores y lecturas", () => {
    const { index } = analyzeSource();
    const definition =
        index.getDefinitionAt({
            line: 6,
            column: 14
        });

    assert.ok(definition);
    assert.equal(definition.name, "total");
    assert.equal(
        definition.kind,
        SemanticOccurrenceKind.DEFINITION
    );
    assert.equal(
        definition.location.startLine,
        4
    );
    assert.equal(
        definition.location.startColumn,
        5
    );

    const references =
        index.getReferencesAt({
            line: 6,
            column: 14
        });

    assert.deepEqual(
        references.map(
            occurrence => [
                occurrence.location
                    .startLine,
                occurrence.location
                    .startColumn,
                occurrence.kind
            ]
        ),
        [
            [
                5,
                5,
                SemanticOccurrenceKind.WRITE
            ],
            [
                5,
                13,
                SemanticOccurrenceKind.REFERENCE
            ],
            [
                6,
                14,
                SemanticOccurrenceKind.REFERENCE
            ]
        ]
    );
    assert.equal(
        index.getReferencesAt(
            {
                line: 6,
                column: 14
            },
            { includeDefinition: true }
        ).length,
        4
    );
});

test("resuelve llamadas locales y conserva built-ins sin definición fuente", () => {
    const { index } = analyzeSource();
    const functionDefinition =
        index.getDefinitionAt({
            line: 10,
            column: 18
        });

    assert.ok(functionDefinition);
    assert.equal(
        functionDefinition.name,
        "SUMA"
    );
    assert.equal(
        functionDefinition.location
            .startLine,
        3
    );
    assert.equal(
        index.getDefinitionAt({
            line: 9,
            column: 17
        }),
        null
    );

    const builtinReferences =
        index.getReferencesAt({
            line: 9,
            column: 17
        });

    assert.equal(
        builtinReferences.length,
        1
    );
    assert.equal(
        builtinReferences[0].name,
        "Longitud"
    );
});

test("navega referencias y llamadas dentro de arreglos literales anidados", () => {
    const sourceCode = [
        "base = 2",
        "DUPLICA(valor)",
        "    retornar valor * 2",
        "Principal()",
        "    datos = [base, DUPLICA(base), [base]]",
        "    escribir datos[0]"
    ].join("\n");
    const { index } =
        analyzeSource(sourceCode);
    const baseDefinition =
        index.getDefinitionAt({
            line: 5,
            column: 37
        });
    const baseReferences =
        index.getReferencesAt({
            line: 5,
            column: 29
        });
    const functionDefinition =
        index.getDefinitionAt({
            line: 5,
            column: 20
        });

    assert.equal(
        baseDefinition.location.startLine,
        1
    );
    assert.deepEqual(
        baseReferences.map(
            occurrence => [
                occurrence.location
                    .startLine,
                occurrence.location
                    .startColumn
            ]
        ),
        [
            [5, 14],
            [5, 28],
            [5, 36]
        ]
    );
    assert.equal(
        functionDefinition.name,
        "DUPLICA"
    );
    assert.equal(
        functionDefinition.location
            .startLine,
        2
    );
});

function analyzeSource(sourceCode = SOURCE) {
    const compilationService =
        new CompilationService();
    const service =
        new DocumentAnalysisService({
            languageDiagnosticsService:
                new LanguageDiagnosticsService(),
            analyzeCost:
                ast =>
                    compilationService
                        .analyzeCostAST(ast)
        });
    const snapshot = service.analyzeDocument({
        uri: "file:///navegacion.clrs",
        version: 1,
        getText: () => sourceCode
    });

    return {
        snapshot,
        index:
            getSemanticNavigationIndex(
                snapshot
            )
    };
}
