import test from "node:test";
import assert from "node:assert/strict";

import {
    DocumentAnalysisService
} from "../src/language/analysis/DocumentAnalysisService.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    LanguageCompletionKind,
    LanguageIntelligenceService
} from "../src/language/intelligence/LanguageIntelligenceService.js";
import {
    MemorySourceResolver
} from "../src/language/linking/SourceResolver.js";
import {
    SourceReading
} from "../src/language/intelligence/SourceReading.js";
import {
    LANGUAGE_WORDS
} from "../src/language/intelligence/LanguageWords.js";
import {
    FalseLiteral,
    KEYWORDS,
    NullLiteral,
    TrueLiteral
} from "../src/lexer/tokens/Index.js";

/** La llamada que se escribe en una posición y su argumento. */
function callAt(sourceCode, position) {
    const call = new SourceReading(sourceCode).callAt(position);

    return call && { name: call.callee.image, activeParameter: call.position };
}

const VALID_SOURCE = [
    "GLOBAL = 1",
    "PROCESA(A[], limite)",
    "    total = Longitud(A)",
    "    retornar total + limite",
    "Principal()",
    "    datos[0] = GLOBAL",
    "    resultado = PROCESA(datos, 2)",
    "    escribir resultado"
].join("\n");

test("completa símbolos visibles, biblioteca y palabras del lenguaje", () => {
    const service =
        new LanguageIntelligenceService();
    const snapshot =
        analyze(VALID_SOURCE);
    const completions =
        service.getCompletions({
            sourceCode: VALID_SOURCE,
            snapshot,
            position: {
                line: 4,
                column: 15
            }
        });
    const byName = new Map(
        completions.map(
            item => [item.label, item]
        )
    );

    assert.equal(
        byName.get("A").kind,
        LanguageCompletionKind.PARAMETER
    );
    assert.equal(
        byName.get("limite").priority,
        0
    );
    assert.equal(
        byName.get("total").kind,
        LanguageCompletionKind.VARIABLE
    );
    assert.equal(
        byName.get("GLOBAL").priority,
        1
    );
    assert.equal(
        byName.get("PROCESA").detail,
        "PROCESA(A[], limite)"
    );
    assert.equal(
        byName.get("Longitud").detail,
        "Longitud(estructura) → Número"
    );
    assert.equal(
        byName.get("mientras").kind,
        LanguageCompletionKind.KEYWORD
    );
    assert.equal(byName.has("datos"), false);
    assert.equal(
        new Set(
            completions.map(
                item => item.label
            )
        ).size,
        completions.length
    );
});

test("hover describe variables, funciones y biblioteca estándar", () => {
    const service =
        new LanguageIntelligenceService();
    const snapshot =
        analyze(VALID_SOURCE);
    const variable = service.getHover({
        sourceCode: VALID_SOURCE,
        snapshot,
        position: {
            line: 4,
            column: 15
        }
    });
    const standard = service.getHover({
        sourceCode: VALID_SOURCE,
        snapshot,
        position: {
            line: 3,
            column: 15
        }
    });
    const call = service.getHover({
        sourceCode: VALID_SOURCE,
        snapshot,
        position: {
            line: 7,
            column: 20
        }
    });

    assert.equal(
        variable.signature,
        "variable total"
    );
    assert.match(
        variable.documentation,
        /línea 3/
    );
    assert.equal(
        standard.signature,
        "Longitud(estructura)"
    );
    assert.match(
        standard.documentation,
        /O\(1\)/
    );
    assert.equal(
        call.signature,
        "PROCESA(A[], limite)"
    );
});

test("mantiene completado y firmas locales mientras el código está incompleto", () => {
    const sourceCode = [
        "PROCESA(A[], limite)",
        "    retornar limite",
        "Principal()",
        "    datos[0] = 1",
        "    resultado = PROCESA(datos, "
    ].join("\n");
    const service =
        new LanguageIntelligenceService();
    const snapshot = analyze(sourceCode);
    const position = {
        line: 5,
        column:
            sourceCode.split("\n")[4]
                .length + 1
    };
    const signature =
        service.getSignatureHelp({
            sourceCode,
            snapshot,
            position
        });
    const completions =
        service.getCompletions({
            sourceCode,
            snapshot,
            position
        });

    assert.equal(snapshot.ok, false);
    assert.equal(
        signature.label,
        "PROCESA(A[], limite)"
    );
    assert.deepEqual(
        signature.parameters.map(
            parameter =>
                parameter.label
        ),
        ["A[]", "limite"]
    );
    assert.equal(
        signature.activeParameter,
        1
    );
    assert.ok(
        completions.some(
            item =>
                item.label === "datos"
        )
    );
    // Todavía no tiene valor: leerla en su propia asignación sería un error.
    assert.equal(
        completions.some(
            item =>
                item.label === "resultado"
        ),
        false
    );
    assert.ok(
        completions.some(
            item =>
                item.label === "PROCESA"
        )
    );
});

test("calcula el parámetro activo en llamadas anidadas", () => {
    const sourceCode =
        "valor = Maximo(1, Minimo(2, ";
    const position = {
        line: 1,
        column: sourceCode.length + 1
    };
    const context =
        callAt(
            sourceCode,
            position
        );
    const help =
        new LanguageIntelligenceService()
            .getSignatureHelp({
                sourceCode,
                snapshot:
                    analyze(sourceCode),
                position
            });

    assert.deepEqual(context, {
        name: "Minimo",
        activeParameter: 1
    });
    assert.equal(help.label, "Minimo(a, b)");
    assert.equal(help.activeParameter, 1);
    assert.equal(
        callAt(
            "escribir \"Maximo(1, \" // Minimo(2, ",
            {
                line: 1,
                column: 31
            }
        ),
        null
    );
});

test("unas comillas sin cerrar no ocultan las llamadas de las líneas siguientes", () => {
    const source = "escribir \"hola\nF(1, ";

    assert.equal(callAt(source, { line: 2, column: 6 })?.name, "F");
    assert.deepEqual(new SourceReading("x = \"abc\nF(1, 2)").calls.map(call => call.callee.image), ["F"]);
});

test("proyecta nombres de parámetros en llamadas locales y estándar", () => {
    const sourceCode = [
        "SUMA(varA, varB)",
        "    retornar varA + varB",
        "Principal()",
        "    resultado = SUMA(10, Longitud(\"Hola\"))",
        "    incompleto = SUMA(30, "
    ].join("\n");
    const service =
        new LanguageIntelligenceService();
    const hints = service.getInlayHints({
        sourceCode,
        snapshot: analyze(sourceCode)
    });

    assert.deepEqual(
        hints.map(hint => ({
            label: hint.label,
            functionName:
                hint.functionName,
            line: hint.position.line,
            column: hint.position.column
        })),
        [
            {
                label: "varA:",
                functionName: "SUMA",
                line: 4,
                column: 22
            },
            {
                label: "varB:",
                functionName: "SUMA",
                line: 4,
                column: 26
            },
            {
                label: "estructura:",
                functionName: "Longitud",
                line: 4,
                column: 35
            },
            {
                label: "varA:",
                functionName: "SUMA",
                line: 5,
                column: 23
            }
        ]
    );
});

test("filtra Inlay Hints por rango e ignora declaraciones, comentarios y cadenas", () => {
    const sourceCode = [
        "SUMA(a, b)",
        "    retornar a + b",
        "Principal()",
        "    primero = SUMA(1, 2)",
        "    texto = \"SUMA(3, 4)\" // SUMA(5, 6)",
        "    segundo = SUMA(",
        "        7,",
        "        8",
        "    )"
    ].join("\n");
    const calls =
        new SourceReading(sourceCode).calls;
    const hints =
        new LanguageIntelligenceService()
            .getInlayHints({
                sourceCode,
                range: {
                    start: {
                        line: 6,
                        column: 1
                    },
                    end: {
                        line: 9,
                        column: 6
                    }
                }
            });

    assert.deepEqual(
        calls.map(call => call.callee.image),
        [
            "SUMA",
            "SUMA"
        ]
    );
    assert.deepEqual(
        hints.map(hint => ({
            label: hint.label,
            position: hint.position
        })),
        [
            {
                label: "a:",
                position: {
                    line: 7,
                    column: 9
                }
            },
            {
                label: "b:",
                position: {
                    line: 8,
                    column: 9
                }
            }
        ]
    );
});

test("conserva símbolos locales en una línea vacía del cuerpo", () => {
    const sourceCode = [
        "SUMA(a)",
        "    valor = a",
        "    ",
        "Principal()",
        "    retornar SUMA(1)"
    ].join("\n");
    const completions =
        new LanguageIntelligenceService()
            .getCompletions({
                sourceCode,
                snapshot:
                    analyze(sourceCode),
                position: {
                    line: 3,
                    column: 5
                }
            });

    assert.ok(
        completions.some(
            item => item.label === "a"
        )
    );
    assert.ok(
        completions.some(
            item =>
                item.label === "valor"
        )
    );
});

test("ofrece hover, firmas y completado dentro de arreglos literales", () => {
    const validSource = [
        "base = 2",
        "DUPLICA(valor)",
        "    retornar valor * 2",
        "Principal()",
        "    datos = [base, DUPLICA(base), [base]]"
    ].join("\n");
    const service =
        new LanguageIntelligenceService();
    const snapshot = analyze(validSource);
    const variable = service.getHover({
        sourceCode: validSource,
        snapshot,
        position: {
            line: 5,
            column: 30
        }
    });
    const call = service.getHover({
        sourceCode: validSource,
        snapshot,
        position: {
            line: 5,
            column: 22
        }
    });
    const incompleteSource = [
        "base = 2",
        "DUPLICA(valor)",
        "    retornar valor * 2",
        "Principal()",
        "    datos = [base, DUPLICA("
    ].join("\n");
    const position = {
        line: 5,
        column:
            incompleteSource
                .split("\n")[4]
                .length + 1
    };
    const incompleteSnapshot =
        analyze(incompleteSource);
    const signature =
        service.getSignatureHelp({
            sourceCode: incompleteSource,
            snapshot: incompleteSnapshot,
            position
        });
    const completions =
        service.getCompletions({
            sourceCode: incompleteSource,
            snapshot: incompleteSnapshot,
            position
        });

    assert.equal(
        variable.signature,
        "variable base"
    );
    assert.match(
        variable.documentation,
        /línea 1/
    );
    assert.equal(
        call.signature,
        "DUPLICA(valor)"
    );
    assert.equal(
        incompleteSnapshot.ok,
        false
    );
    assert.equal(
        signature.label,
        "DUPLICA(valor)"
    );
    assert.equal(
        signature.activeParameter,
        0
    );
    assert.ok(
        completions.some(
            item => item.label === "base"
        )
    );
});

function analyze(sourceCode) {
    return new DocumentAnalysisService({
        languageDiagnosticsService:
            new LanguageDiagnosticsService(),
        analyzeCost() {
            return null;
        }
    }).analyzeDocument({
        uri: "file:///intelligence.clrs",
        version: 1,
        getText: () => sourceCode
    });
}

test("los nombres de los archivos incluidos se ofrecen igual con errores que sin ellos", () => {
    const sourceResolver = new MemorySourceResolver({
        "/p/lib/util.clrs": [
            "incluir \"./base.clrs\"", "LIMITE = 10", "si LIMITE > 1", "    interna = 2",
            "para i = 1 hasta 2", "    escribir i",
            "Total(A[], n)", "    suma = 0", "    retornar suma"
        ].join("\n"),
        "/p/lib/base.clrs": "Base(x)\n    retornar x\nMaximo(a, b)\n    retornar a"
    });
    const service = new LanguageIntelligenceService({ sourceResolver });
    const request = (marked, sourcePath = "/p/main.clrs") => {
        const before = marked.slice(0, marked.indexOf("|")).split("\n");
        const sourceCode = marked.replace("|", "");

        return {
            sourceCode,
            position: { line: before.length, column: before.at(-1).length + 1 },
            snapshot: new DocumentAnalysisService({
                languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver }),
                analyzeCost() { return null; }
            }).analyzeDocument({ uri: "main", version: 1, getText: () => sourceCode, sourcePath })
        };
    };
    const names = input => service.getCompletions(input)
        .filter(item => item.priority < 2)
        .map(({ label, kind, detail, documentation }) => ({ label, kind, detail, documentation }));
    const header = "incluir \"./lib/util.clrs\"\n";
    const valid = request(`${header}x = 1\n|`);

    assert.equal(valid.snapshot.ok, true);
    assert.deepEqual(names(valid).map(item => item.label), ["Base", "LIMITE", "Maximo", "Total", "x"]);

    // Un nombre a medias y una llamada sin cerrar.
    for (const line of ["z = Tot|", "z = (Tot|", "z = Total([1], |"]) {
        const broken = request(`${header}x = 1\n${line}`);

        assert.equal(broken.snapshot.ok, false, line);
        assert.deepEqual(names(broken), names(valid), line);
    }

    const signature = service.getSignatureHelp(request(`${header}x = Total([1], |`));
    assert.equal(signature.label, "Total(A[], n)");
    assert.equal(signature.activeParameter, 1);
    // La función incluida gana a la de la biblioteca, y la propia a ambas.
    assert.match(service.getSignatureHelp(request(`${header}x = Maximo(|`)).documentation, /lib\/base\.clrs/u);
    assert.equal(service.getSignatureHelp(request(`${header}Total(z)\n    retornar z\nx = Total(|`)).label, "Total(z)");

    // La ayuda dice lo mismo que con el documento correcto.
    const hovered = service.getHover(request(`${header}escribir To|tal([1], 1)`));
    assert.match(hovered.documentation, /lib\/util\.clrs, línea 7/u);
    assert.deepEqual(service.getHover(request(`${header}escribir To|tal([1], y)`)), hovered);
    assert.match(service.getHover(request(`${header}escribir LIM|ITE + y`)).documentation, /lib\/util\.clrs, línea 2/u);

    // Sin archivo, o si no existe, las demás sugerencias siguen disponibles.
    for (const input of [request(`${header}x = 1\nz = Tot|`, null), request("incluir \"./nada.clrs\"\nx = 1\nz = Tot|")]) {
        assert.deepEqual(names(input).map(item => item.label), ["x"]);
    }
});

/** Una petición con el cursor en «|», en un documento que incluye `./lib.clrs`. */
function requestAt(marked, library = "") {
    const sourceResolver = new MemorySourceResolver({ "/p/lib.clrs": library });
    const before = marked.slice(0, Math.max(marked.indexOf("|"), 0)).split("\n");
    const sourceCode = marked.replace("|", "");

    return {
        service: new LanguageIntelligenceService({ sourceResolver }),
        request: {
            sourceCode,
            position: { line: before.length, column: before.at(-1).length + 1 },
            snapshot: new DocumentAnalysisService({
                languageDiagnosticsService: new LanguageDiagnosticsService({ sourceResolver }),
                analyzeCost: () => null
            }).analyzeDocument({ uri: "main", version: 1, getText: () => sourceCode, sourcePath: "/p/main.clrs" })
        }
    };
}

test("las indicaciones y las firmas son de la función que se llama de verdad", () => {
    const hints = (source, library) => {
        const { service, request } = requestAt(source, library);

        return service.getInlayHints(request).map(({ label }) => label).join(" ");
    };
    const signature = marked => {
        const { service, request } = requestAt(marked);

        return service.getSignatureHelp(request)?.label ?? null;
    };
    const nested = "F(a)\n    H(b, c)\n        retornar b\n    retornar H(1, 2)\nH(z)\n    retornar z\nescribir H(5)";

    // Dos funciones con el mismo nombre, una dentro de otra.
    assert.equal(hints(nested), "b: c: z:");
    assert.equal(signature(nested.replace("H(1, 2)", "H(1, |2)")), "H(b, c)");
    assert.equal(signature(nested.replace("H(5)", "H(|5)")), "H(z)");
    // Una función incluida, también si tiene el nombre de una de la biblioteca.
    assert.equal(hints("incluir \"./lib.clrs\"\nescribir Doble(2)", "Doble(numero)\n    retornar numero * 2"), "numero:");
    assert.equal(hints("incluir \"clrs.lib.std\"\nincluir \"./lib.clrs\"\nescribir Maximo(1, 2)",
        "Maximo(uno, otro)\n    retornar uno"), "uno: otro:");
    // Un parámetro que se llama como una función de la biblioteca no es esa función.
    assert.equal(signature("F(Longitud)\n    retornar Longitud(|1)"), null);
});

test("no se sugiere código dentro de una cadena, ni se explica lo que dice", () => {
    const suggestions = marked => {
        const { service, request } = requestAt(marked);

        return service.getCompletions(request).length;
    };
    const hover = marked => {
        const { service, request } = requestAt(marked);

        return service.getHover(request);
    };

    assert.equal(suggestions("total = 1\nescribir \"el |\""), 0);
    assert.equal(suggestions("total = 1\nescribir \"el |"), 0);
    assert.ok(suggestions("total = 1\nescribir \"el\", |") > 0);

    for (const marked of ["total = 1\nescribir \"el to|tal\"", "total = 1 // el to|tal", "/* Longi|tud */ total = 1", "// si pa|ra"]) {
        assert.equal(hover(marked), null, marked);
    }
});

test("al completar una llamada que ya tiene paréntesis sólo cambia el nombre", () => {
    const completion = marked => {
        const { service, request } = requestAt(`Sumar(a, b)\n    retornar a + b\n${marked}`);

        return service.getCompletions(request).find(({ label }) => label === "Sumar");
    };

    assert.equal(completion("escribir Su|(1, 2)").insertAsReference, true);
    assert.equal(completion("escribir Su|").insertAsReference, undefined);
    assert.equal(completion("escribir Su| + (1)").insertAsReference, undefined);
});

test("se explican todas las palabras del lenguaje", () => {
    const words = [...KEYWORDS, TrueLiteral, FalseLiteral, NullLiteral]
        .map(({ PATTERN }) => PATTERN.source?.replaceAll("\\b", "") ?? PATTERN);

    assert.deepEqual([...LANGUAGE_WORDS.keys()].sort(), words.sort());
});
