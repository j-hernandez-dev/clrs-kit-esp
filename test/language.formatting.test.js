import test from "node:test";
import assert from "node:assert/strict";

import {
    tokenize
} from "../src/lexer/Lexer.js";
import {
    parseSource,
    tryParseSource
} from "../src/language/LanguageFrontend.js";
import {
    findCommentRanges
} from "../src/language/SourceComments.js";
import {
    CLRSFormatter
} from "../src/language/formatting/CLRSFormatter.js";
import {
    CLRSDocumentFormattingProvider
} from "../extension/providers/FormattingProvider.js";
import {
    createProgram,
    createRandom,
    pick
} from "./support/RandomPrograms.js";

test("normaliza sangría y espacios sin alterar cadenas o comentarios", () => {
    const source = [
        "// Programa de prueba",
        "Principal( a,b[] )",
        "  x=1+ -2 // conserva el comentario",
        "  si x==1",
        "      escribir \"http://ejemplo\",x",
        "  sino si x>=2",
        "      // rama alternativa",
        "      leer a,b",
        "  sino",
        "      retornar -x",
        ""
    ].join("\n");
    const ast = parseSource(source).ast;
    const formatted =
        new CLRSFormatter().format(
            source,
            {
                ast,
                tabSize: 4,
                insertSpaces: true
            }
        );

    assert.equal(
        formatted,
        [
            "// Programa de prueba",
            "Principal(a, b[])",
            "    x = 1 + -2  // conserva el comentario",
            "    si x == 1",
            "        escribir \"http://ejemplo\", x",
            "    sino si x >= 2",
            "        // rama alternativa",
            "        leer a, b",
            "    sino",
            "        retornar -x",
            ""
        ].join("\n")
    );
});

test("respeta tabulaciones, CRLF y resulta idempotente", () => {
    const source = [
        "SUMA(a,b)",
        "  mientras a<b",
        "      a=a+1",
        "  retornar a",
        ""
    ].join("\r\n");
    const formatter = new CLRSFormatter();
    const first = formatter.format(source, {
        ast: parseSource(source).ast,
        tabSize: 8,
        insertSpaces: false
    });
    const second = formatter.format(first, {
        ast: parseSource(first).ast,
        tabSize: 8,
        insertSpaces: false
    });

    assert.equal(
        first,
        [
            "SUMA(a, b)",
            "\tmientras a < b",
            "\t\ta = a + 1",
            "\tretornar a",
            ""
        ].join("\r\n")
    );
    assert.equal(second, first);
});

test("distingue continuaciones agrupadas de bloques estructurales", () => {
    const source = [
        "SUMA(a,b)",
        "  retornar a+b",
        "Principal()",
        "  resultado=SUMA(",
        "  1,",
        "  2",
        "  )"
    ].join("\n");
    const formatted =
        new CLRSFormatter().format(
            source,
            {
                ast: parseSource(source).ast,
                tabSize: 4,
                insertSpaces: true
            }
        );

    assert.equal(
        formatted,
        [
            "SUMA(a, b)",
            "    retornar a + b",
            "Principal()",
            "    resultado = SUMA(",
            "        1,",
            "        2",
            "    )"
        ].join("\n")
    );
});

test("formatea arreglos literales compactos y multidimensionales", () => {
    const source = [
        "Principal()",
        "  compacto=[1,[\"a\",VERDAD],SUMA(1,2)]",
        "  matriz=[",
        "  1,",
        "  [",
        "  2,",
        "  3",
        "  ],",
        "  []",
        "  ]"
    ].join("\n");
    const formatter = new CLRSFormatter();
    const first = formatter.format(source, {
        ast: parseSource(source).ast,
        tabSize: 4,
        insertSpaces: true
    });
    const second = formatter.format(first, {
        ast: parseSource(first).ast,
        tabSize: 4,
        insertSpaces: true
    });

    assert.equal(
        first,
        [
            "Principal()",
            "    compacto = [1, [\"a\", VERDAD], SUMA(1, 2)]",
            "    matriz = [",
            "        1,",
            "        [",
            "            2,",
            "            3",
            "        ],",
            "        []",
            "    ]"
        ].join("\n")
    );
    assert.equal(second, first);
});

test("el proveedor produce una sola edición completa y evita fuentes inválidas", () => {
    const source =
        "Principal()\n  x=1\n";
    const document = createDocument(source);
    const provider =
        new CLRSDocumentFormattingProvider({
            vscodeApi: createVSCodeApi(),
            documentAnalysisService: {
                analyzeDocument() {
                    return {
                        ast:
                            parseSource(source)
                                .ast
                    };
                }
            },
            formatter:
                new CLRSFormatter(),
            languageId: "clrs-es",
            developerLogger: {
                error() {}
            }
        });
    const edits =
        provider
            .provideDocumentFormattingEdits(
                document,
                {
                    tabSize: 4,
                    insertSpaces: true
                }
            );

    assert.equal(edits.length, 1);
    assert.equal(
        edits[0].newText,
        "Principal()\n    x = 1\n"
    );
    assert.equal(edits[0].range.end.offset, source.length);

    provider.documentAnalysisService = {
        analyzeDocument() {
            return { ast: null };
        }
    };

    assert.deepEqual(
        provider
            .provideDocumentFormattingEdits(
                document,
                {
                    tabSize: 4,
                    insertSpaces: true
                }
            ),
        []
    );
});

function createDocument(source) {
    return {
        languageId: "clrs-es",
        uri: {
            toString() {
                return "file:///formato.clrs";
            }
        },
        version: 1,
        getText() {
            return source;
        },
        positionAt(offset) {
            return { offset };
        }
    };
}

function createVSCodeApi() {
    return {
        Range: class Range {
            constructor(start, end) {
                this.start = start;
                this.end = end;
            }
        },
        TextEdit: {
            replace(range, newText) {
                return {
                    range,
                    newText
                };
            }
        }
    };
}

test("formatear cualquier programa conserva lo que dice, sus comentarios y es estable", () => {
    const random = createRandom(31);
    const comments = ["// nota", "/* una */", "/* dos\n   * tres\n   */", "/**\n * título\n *   sangrada\n */"];
    const withoutLocations = ast => JSON.stringify(ast, (key, value) => key === "location" ? undefined : value);
    const commentsOf = source => findCommentRanges(source)
        .map(({ startOffset, endOffset }) => source.slice(startOffset, endOffset).replace(/\r?\n\s*/gu, "\n").trimEnd());
    const sometimes = (probability, create, otherwise = "") => random() < probability ? create() : otherwise;

    // Espacios de más, líneas en blanco, comentarios en cualquier parte y saltos dentro de paréntesis.
    const disorder = text => {
        let depth = 0;

        return tokenize(text).map(({ image }, index) => {
            const gap = index === 0 ? "" : depth > 0
                ? sometimes(0.1, () => `\n${" ".repeat(random() * 12)}`, " ")
                : sometimes(0.05, () => " /* aquí */ ", pick(random, [" ", "   "]));

            depth += /^[([]$/u.test(image) ? 1 : /^[)\]]$/u.test(image) ? -1 : 0;
            return gap + image;
        }).join("") + sometimes(0.2, () => pick(random, ["   ", " // fin", "/* fin */"]));
    };

    for (let count = 0; count < 300; count += 1) {
        const { header, lines } = createProgram(random);
        const width = pick(random, [1, 2, 3, 8]);
        const eol = pick(random, ["\n", "\r\n"]);
        const source = [...header, ...lines.flatMap(({ depth, text }) => {
            const indent = sometimes(0.2, () => "\t".repeat(depth), " ".repeat(depth * width));

            return [
                ...sometimes(0.1, () => [pick(random, ["", "   "])], []),
                ...sometimes(0.15, () => [indent + pick(random, comments).replaceAll("\n", `\n${indent}`)], []),
                indent + disorder(text)
            ];
        })].join("\n").replaceAll("\n", eol);
        const parsed = tryParseSource(source);

        // Mezclar tabulaciones y espacios puede dar otra sangría.
        if (!parsed.ok) { continue; }

        const options = { tabSize: pick(random, [2, 4]), insertSpaces: random() < 0.7 };
        const formatted = new CLRSFormatter().format(source, { ast: parsed.value.ast, ...options });
        const again = parseSource(formatted);

        assert.equal(withoutLocations(again.ast), withoutLocations(parsed.value.ast), source);
        assert.deepEqual(commentsOf(formatted), commentsOf(source), source);
        assert.equal(new CLRSFormatter().format(formatted, { ast: again.ast, ...options }), formatted, source);
        assert.equal(/(?<!\r)\n/u.test(formatted), eol === "\n" && formatted.includes("\n"), "Conserva los saltos de línea");
    }
});
