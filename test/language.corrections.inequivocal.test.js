import test from "node:test";
import assert from "node:assert/strict";

import {
    CLRSCorrectionPlanner
} from "../src/language/corrections/index.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    tryParseSource
} from "../src/language/LanguageFrontend.js";

test("cambia la asignación inequívoca de una condición por igualdad", () => {
    const sourceCode = [
        "Principal()",
        "    edad = 18",
        "    si edad = 18",
        "        escribir edad"
    ].join("\n");
    const plans = plan(sourceCode);

    assert.equal(plans.length, 1);
    assert.equal(
        plans[0].correctionId,
        "replace-assignment-with-equality"
    );
    assert.equal(
        plans[0].preferred,
        true
    );
    assert.deepEqual(
        plans[0].edits,
        [{
            location: {
                startLine: 3,
                startColumn: 13,
                endLine: 3,
                endColumn: 13
            },
            newText: "=="
        }]
    );

    const corrected = applyPlan(
        sourceCode,
        plans[0]
    );

    assert.equal(
        corrected.split("\n")[2],
        "    si edad == 18"
    );
    assert.equal(
        tryParseSource(corrected).ok,
        true
    );
});

test("corrige conjuntamente varias asignaciones de la misma condición", () => {
    const sourceCode = [
        "Principal()",
        "    a = 1",
        "    b = 2",
        "    mientras a = 1 y b = 2",
        "        a = a + 1"
    ].join("\n");
    const plans = plan(sourceCode);

    assert.equal(plans.length, 1);
    assert.deepEqual(
        plans[0].edits.map(
            edit => [
                edit.location.startColumn,
                edit.newText
            ]
        ),
        [
            [16, "=="],
            [24, "=="]
        ]
    );
    assert.equal(
        applyPlan(
            sourceCode,
            plans[0]
        ).split("\n")[3],
        "    mientras a == 1 y b == 2"
    );
});

test("admite condiciones de sino si y conserva cadenas y comentarios", () => {
    const sourceCode = [
        "Principal()",
        "    valor = 1",
        "    si valor == 0",
        "        escribir \"=\"",
        "    sino si valor = 1  // comparar",
        "        escribir valor"
    ].join("\n");
    const plans = plan(sourceCode);

    assert.equal(plans.length, 1);
    assert.deepEqual(
        plans[0].targetLocation,
        {
            startLine: 5,
            startColumn: 19,
            endLine: 5,
            endColumn: 19
        }
    );
});

test("no altera asignaciones válidas ni inicializadores para", () => {
    const sourceCode = [
        "Principal()",
        "    total = 0",
        "    para i = 1 hasta 3",
        "        total = total + i"
    ].join("\n");
    const diagnostics = [{
        code: "CLRS_PARSER_ERROR",
        phase: "parser",
        location: location(3, 5)
    }];

    assert.deepEqual(
        new CLRSCorrectionPlanner()
            .planInequivocalCorrections({
                sourceCode,
                diagnostics
            }),
        []
    );
});

test("no propone cambiar una condición por un error de otra línea", () => {
    assert.deepEqual(plan("x = (1\nsi x = 3\n    escribir x"), []);
});

test("corrige la condición aunque ocupe varias líneas o haya más errores después", () => {
    const edits = sourceCode => plan(sourceCode).flatMap(item => item.edits)
        .map(({ location }) => [location.startLine, location.startColumn]);

    assert.deepEqual(edits("a = 1\nsi (a = 3 y\n    a = 0)\n    escribir a"), [[2, 7], [3, 7]]);
    assert.deepEqual(edits("a = 1\nsi a = 3\n    escribir a\nescribir ("), [[2, 6]]);
});

test("rechaza condiciones incompletas aunque contengan el operador", () => {
    const sourceCode = [
        "Principal()",
        "    si valor =",
        "        escribir valor"
    ].join("\n");

    assert.deepEqual(plan(sourceCode), []);
});

test("no actúa sin el código, fase y ubicación diagnóstica correspondientes", () => {
    const sourceCode = [
        "Principal()",
        "    si valor = 1",
        "        escribir valor"
    ].join("\n");
    const planner =
        new CLRSCorrectionPlanner();

    assert.deepEqual(
        planner.planInequivocalCorrections({
            sourceCode,
            diagnostic: {
                code:
                    "CLRS_UNDEFINED_IDENTIFIER",
                phase: "semantic",
                location: location(2, 5)
            }
        }),
        []
    );
    assert.deepEqual(
        planner.planInequivocalCorrections({
            sourceCode,
            diagnostic: {
                code: {
                    value:
                        "CLRS_PARSER_ERROR"
                },
                phase: "semantic",
                location: location(2, 5)
            }
        }),
        []
    );
    assert.deepEqual(
        planner.planInequivocalCorrections({
            sourceCode,
            diagnostic: {
                code:
                    "CLRS_PARSER_ERROR",
                phase: "parser"
            }
        }),
        []
    );
});

test("crea el arreglo donde no se vacía en cada vuelta ni se comparte entre filas", () => {
    const cases = [
        // Fuera de los ciclos que recorren sus posiciones.
        ["para i = 0 hasta 9", "    A[i] = i"],
        ["para i = 0 hasta 9", "    para j = 0 hasta 9", "        M[i][j] = 0"],
        ["i = 0", "mientras i < 9", "    A[i] = i", "    i = i + 1"],
        ["k = 0", "para i = 0 hasta 9", "    si i > 3", "        A[k] = i", "        k = k + 1"],
        // La fila de una matriz es nueva en cada vuelta del ciclo exterior.
        ["M = []", "para i = 0 hasta 2", "    para j = 0 hasta 2", "        fila[j] = j", "    M[i] = fila"],
        ["M = []", "para i = 0 hasta 2", "    fila[0] = i", "    fila[1] = 2 * i", "    M[i] = fila"],
        // Donde se ve en todos los lugares que lo usan, y en su función.
        ["x = 1", "si x > 1", "    escribir x", "sino", "    A[0] = 1", "escribir A"],
        ["x = 1", "si x > 1", "    escribir x", "sino", "    A[0] = 1", "    escribir A"],
        ["F()", "    leer A[0]", "    retornar A", "B = F()"]
    ];
    const lines = cases.map(source => {
        const sourceCode = source.join("\r\n");
        const [{ title, edits: [edit] }, ...others] = plan(sourceCode);
        const corrected = sourceCode.slice(0, edit.startOffset) + edit.newText + sourceCode.slice(edit.endOffset);

        assert.deepEqual([title, others], [`Crear el arreglo con «${edit.newText.trim()}»`, []]);
        return corrected.split("\r\n").findIndex((line, index) => line !== source[index]);
    });

    assert.deepEqual(lines, [0, 0, 1, 1, 2, 2, 1, 4, 1]);
});

test("el plan y todas sus ediciones permanecen inmutables", () => {
    const result = plan([
        "Principal()",
        "    si dato = 1",
        "        escribir dato"
    ].join("\n"));

    assert.equal(
        Object.isFrozen(result),
        true
    );
    assert.equal(
        Object.isFrozen(result[0]),
        true
    );
    assert.equal(
        Object.isFrozen(
            result[0].edits
        ),
        true
    );
    assert.equal(
        Object.isFrozen(
            result[0].edits[0]
                .location
        ),
        true
    );
});

function plan(sourceCode) {
    const diagnostics =
        new LanguageDiagnosticsService()
            .diagnose(sourceCode);

    return new CLRSCorrectionPlanner()
        .planInequivocalCorrections({
            sourceCode,
            diagnostics
        });
}

function location(line, column) {
    return {
        startLine: line,
        startColumn: column,
        endLine: line,
        endColumn: column
    };
}

function applyPlan(sourceCode, plan) {
    const lines = sourceCode.split("\n");
    const edits = [...plan.edits].sort(
        (left, right) =>
            right.location.startLine -
                left.location.startLine ||
            right.location.startColumn -
                left.location.startColumn
    );

    for (const edit of edits) {
        const lineIndex =
            edit.location.startLine - 1;
        const line = lines[lineIndex];
        const start =
            edit.location.startColumn - 1;
        const end =
            edit.location.endColumn;

        lines[lineIndex] =
            line.slice(0, start) +
            edit.newText +
            line.slice(end);
    }

    return lines.join("\n");
}
