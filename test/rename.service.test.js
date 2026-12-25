import test from "node:test";
import assert from "node:assert/strict";

import {
    DocumentAnalysisService
} from "../src/language/analysis/DocumentAnalysisService.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    RenameService
} from "../src/language/refactoring/RenameService.js";
import {
    getSemanticNavigationIndex
} from "../src/semantic/SemanticNavigationIndex.js";
import {
    createRandom,
    createValidPrograms,
    programText
} from "./support/RandomPrograms.js";

const SOURCE = [
    "GLOBAL = 1",
    "CALCULA(valor)",
    "    total = valor + GLOBAL",
    "    total = total + 1",
    "    retornar total",
    "Principal()",
    "    resultado = CALCULA(GLOBAL)"
].join("\n");

test("renombra declaración, escrituras y lecturas del mismo binding", () => {
    const snapshot = analyze(SOURCE);
    const service = new RenameService();
    const position = {
        line: 5,
        column: 14
    };
    const prepared =
        service.prepareRename({
            snapshot,
            position
        });
    const plan = service.planRename({
        snapshot,
        position,
        newName: "acumulado"
    });

    assert.equal(
        prepared.name,
        "total"
    );
    assert.deepEqual(
        prepared.location,
        {
            startLine: 5,
            startColumn: 14,
            endLine: 5,
            endColumn: 18
        }
    );
    assert.equal(plan.oldName, "total");
    assert.equal(
        plan.newName,
        "acumulado"
    );
    assert.deepEqual(
        plan.edits.map(edit => [
            edit.location.startLine,
            edit.location.startColumn,
            edit.newText
        ]),
        [
            [3, 5, "acumulado"],
            [4, 5, "acumulado"],
            [4, 13, "acumulado"],
            [5, 14, "acumulado"]
        ]
    );
});

test("renombra una función desde su llamada", () => {
    const snapshot = analyze(SOURCE);
    const plan =
        new RenameService()
            .planRename({
                snapshot,
                position: {
                    line: 7,
                    column: 18
                },
                newName: "COMPUTA"
            });

    assert.deepEqual(
        plan.edits.map(edit => [
            edit.location.startLine,
            edit.location.startColumn
        ]),
        [
            [2, 1],
            [7, 17]
        ]
    );
});

test("rechaza nombres inválidos, reservados y colisiones visibles", () => {
    const snapshot = analyze(SOURCE);
    const service = new RenameService();
    const totalPosition = {
        line: 5,
        column: 14
    };

    assertRenameError(
        () => service.planRename({
            snapshot,
            position: totalPosition,
            newName: "nuevo valor"
        }),
        "CLRS_RENAME_INVALID_IDENTIFIER"
    );
    assertRenameError(
        () => service.planRename({
            snapshot,
            position: totalPosition,
            newName: "si"
        }),
        "CLRS_RENAME_RESERVED_IDENTIFIER"
    );
    assertRenameError(
        () => service.planRename({
            snapshot,
            position: totalPosition,
            newName: "NULO"
        }),
        "CLRS_RENAME_RESERVED_IDENTIFIER"
    );
    assertRenameError(
        () => service.planRename({
            snapshot,
            position: totalPosition,
            newName: "valor"
        }),
        "CLRS_RENAME_COLLISION"
    );
    assertRenameError(
        () => service.planRename({
            snapshot,
            position: totalPosition,
            newName: "GLOBAL"
        }),
        "CLRS_RENAME_COLLISION"
    );
});

test("detecta capturas locales al renombrar un símbolo global", () => {
    const snapshot = analyze(SOURCE);

    assertRenameError(
        () => new RenameService()
            .planRename({
                snapshot,
                position: {
                    line: 1,
                    column: 1
                },
                newName: "resultado"
            }),
        "CLRS_RENAME_COLLISION"
    );
});

test("impide renombrar predefinidos o documentos inválidos", () => {
    const sourceCode = [
        "incluir \"clrs.lib.std\"",
        "Principal()",
        "    A[0] = 1",
        "    n = Longitud(A)"
    ].join("\n");
    const service = new RenameService();

    assertRenameError(
        () => service.prepareRename({
            snapshot: analyze(sourceCode),
            position: {
                line: 4,
                column: 10
            }
        }),
        "CLRS_RENAME_BUILTIN"
    );
    assertRenameError(
        () => service.prepareRename({
            snapshot:
                analyze("Principal("),
            position: {
                line: 1,
                column: 1
            }
        }),
        "CLRS_RENAME_INVALID_DOCUMENT"
    );
});

test("una función local que sustituye un nombre estándar sí es renombrable", () => {
    const sourceCode = [
        "Longitud(x)",
        "    retornar x",
        "Principal()",
        "    resultado = Longitud(1)"
    ].join("\n");
    const plan =
        new RenameService()
            .planRename({
                snapshot:
                    analyze(sourceCode),
                position: {
                    line: 4,
                    column: 18
                },
                newName: "TAMANO"
            });

    assert.equal(plan.edits.length, 2);
});

test("renombra todas las referencias dentro de arreglos literales anidados", () => {
    const sourceCode = [
        "base = 2",
        "DUPLICA(valor)",
        "    retornar valor * 2",
        "Principal()",
        "    datos = [base, DUPLICA(base), [base]]"
    ].join("\n");
    const plan = new RenameService()
        .planRename({
            snapshot: analyze(sourceCode),
            position: {
                line: 5,
                column: 29
            },
            newName: "origen"
        });

    assert.deepEqual(
        plan.edits.map(edit => [
            edit.location.startLine,
            edit.location.startColumn,
            edit.newText
        ]),
        [
            [1, 1, "origen"],
            [5, 14, "origen"],
            [5, 28, "origen"],
            [5, 36, "origen"]
        ]
    );
});

test("también con el cursor justo al final del nombre, donde queda al escribirlo", () => {
    const snapshot = analyze(SOURCE);
    const service = new RenameService();

    for (const column of [5, 7, 10]) {
        assert.equal(service.prepareRename({ snapshot, position: { line: 3, column } }).name, "total", String(column));
    }

    assertRenameError(
        () => service.prepareRename({ snapshot, position: { line: 3, column: 11 } }),
        "CLRS_RENAME_SYMBOL_REQUIRED"
    );
});

test("rechaza el nombre que otra función asigna en uno de sus bloques", () => {
    // Con «c», G dejaría de leer la variable de fuera: sería local en toda ella.
    const snapshot = analyze([
        "n = 7", "G(i)", "    si i > 1", "        c = 2", "        escribir c", "    retornar n"
    ].join("\n"));
    const rename = newName => new RenameService()
        .planRename({ snapshot, position: { line: 1, column: 1 }, newName });

    assertRenameError(() => rename("c"), "CLRS_RENAME_COLLISION");
    assert.equal(rename("limite").edits.length, 2);
});

test("cambiar un nombre nunca cambia a qué se refiere cada uno", () => {
    // Cada aparición con el símbolo al que apunta, numerado por orden.
    const bindings = snapshot => {
        const symbols = new Map();

        return getSemanticNavigationIndex(snapshot).occurrences.map(({ symbol, kind, location }) => {
            symbols.set(symbol, symbols.get(symbol) ?? symbols.size);
            return `${location.startLine} ${symbols.get(symbol)} ${kind}`;
        }).join("\n");
    };
    const rename = (sourceCode, edits) => {
        const lines = sourceCode.split("\n");

        for (const { location, newText } of edits.toSorted((left, right) => right.location.startColumn - left.location.startColumn)) {
            const line = lines[location.startLine - 1];

            lines[location.startLine - 1] = line.slice(0, location.startColumn - 1) + newText + line.slice(location.endColumn);
        }

        return lines.join("\n");
    };
    let renamed = 0;

    for (const program of createValidPrograms(createRandom(42), 60, source => analyze(source).ok)) {
        const sourceCode = programText(program);
        const snapshot = analyze(sourceCode);
        const index = getSemanticNavigationIndex(snapshot);
        const names = [...new Set(index.occurrences.map(({ name }) => name)), "nuevo"];

        for (const symbol of new Set(index.occurrences.map(occurrence => occurrence.symbol))) {
            const definition = index.getDefinition(symbol)?.location;

            for (const newName of definition == null ? [] : names) {
                let plan;

                try {
                    plan = new RenameService().planRename({
                        snapshot, position: { line: definition.startLine, column: definition.startColumn }, newName
                    });
                } catch {
                    continue;
                }

                const result = rename(sourceCode, plan.edits);

                assert.equal(bindings(analyze(result)), bindings(snapshot), `${symbol.name} → ${newName}\n${sourceCode}\n${result}`);
                renamed += 1;
            }
        }
    }

    assert.ok(renamed > 500, String(renamed));
});

function analyze(sourceCode) {
    return new DocumentAnalysisService({
        languageDiagnosticsService:
            new LanguageDiagnosticsService(),
        analyzeCost() {
            return null;
        }
    }).analyzeDocument({
        uri: "file:///rename.clrs",
        version: 1,
        getText: () => sourceCode
    });
}

function assertRenameError(
    operation,
    code
) {
    assert.throws(
        operation,
        error => error.code === code
    );
}
