import test from "node:test";
import assert from "node:assert/strict";

import {
    DocumentAnalysisService
} from "../src/language/analysis/DocumentAnalysisService.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    SemanticTokenService
} from "../src/language/intelligence/SemanticTokenService.js";
import {
    CLRSSemanticTokensProvider
} from "../extension/providers/SemanticTokensProvider.js";

test("codifica tipos y modificadores según la leyenda de VS Code", () => {
    const vscode = createFakeVSCode();
    const provider =
        new CLRSSemanticTokensProvider({
            vscodeApi: vscode,
            documentAnalysisService:
                new DocumentAnalysisService({
                    languageDiagnosticsService:
                        new LanguageDiagnosticsService(),
                    analyzeCost() {
                        return null;
                    }
                }),
            semanticTokenService:
                new SemanticTokenService(),
            languageId: "clrs-es",
            developerLogger: {
                error() {
                    assert.fail(
                        "No se esperaba un error interno."
                    );
                }
            }
        });
    const document = createDocument([
        "Principal()",
        "    dato = 1",
        "    dato = dato + Longitud(\"a\")"
    ].join("\n"));
    const result =
        provider
            .provideDocumentSemanticTokens(
                document
            );

    assert.deepEqual(
        provider.legend.tokenTypes,
        [
            "function", "variable", "parameter", "type", "struct", "property", "method",
            "keyword", "class", "operator", "enumMember", "string"
        ]
    );
    assert.deepEqual(
        provider.legend.tokenModifiers,
        [
            "declaration",
            "modification",
            "defaultLibrary"
        ]
    );
    assert.deepEqual(
        result.entries,
        [
            [0, 0, 9, 0, 1],
            [1, 4, 4, 1, 1],
            [2, 4, 4, 1, 2],
            [2, 11, 4, 1, 0],
            [2, 18, 8, 0, 4]
        ]
    );
    assert.deepEqual(
        provider.provideDocumentSemanticTokens({
            ...createDocument("dato = 1\n/* #implementa RF-001 */\n"),
            uri: { toString: () => "file:///requisitos.clrs" }
        }).entries,
        [
            [0, 0, 4, 1, 1],
            [1, 3, 11, 7, 0],
            [1, 15, 6, 10, 0]
        ]
    );
    // Una estructura y su campo comparten la leyenda con los requisitos.
    assert.deepEqual(
        provider.provideDocumentSemanticTokens({
            ...createDocument("Nodo\n    y: Real64"),
            uri: { toString: () => "file:///nodo.clrs" }
        }).entries,
        [
            [0, 0, 4, 4, 1],
            [1, 4, 1, 5, 1],
            [1, 7, 6, 3, 4]
        ]
    );

    provider.dispose();
    assert.deepEqual(
        provider
            .provideDocumentSemanticTokens(
                document
            ).entries,
        []
    );
});

function createDocument(sourceCode) {
    return {
        uri: {
            toString() {
                return "file:///tokens.clrs";
            }
        },
        languageId: "clrs-es",
        version: 1,
        sourceCode,
        getText() {
            return this.sourceCode;
        }
    };
}

function createFakeVSCode() {
    class SemanticTokensLegend {
        constructor(
            tokenTypes,
            tokenModifiers
        ) {
            this.tokenTypes = tokenTypes;
            this.tokenModifiers =
                tokenModifiers;
        }
    }

    class SemanticTokensBuilder {
        constructor(legend) {
            this.legend = legend;
            this.entries = [];
        }

        push(...entry) {
            this.entries.push(entry);
        }

        build() {
            return {
                entries: this.entries
            };
        }
    }

    return {
        SemanticTokensLegend,
        SemanticTokensBuilder
    };
}
