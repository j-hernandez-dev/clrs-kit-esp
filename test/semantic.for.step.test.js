import test from "node:test";
import assert from "node:assert/strict";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { evaluateLiteralStep, forLoopStep } from "../src/ast/statements/ForNode.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";

/**
 * Como en CLRS (`by`), el paso es una magnitud positiva y la dirección la
 * dan `hasta` o `bajahasta`. Un literal inválido se rechaza en la
 * semántica; un paso calculado se comprueba al ejecutar.
 */

function diagnosticsOf(lines) {
    const ast = parseSource(lines.join("\n")).ast;

    try {
        new SemanticAnalyzer().analyze(ast);
    } catch (error) {
        return (error.diagnostics ?? [error]).map(diagnostic => ({
            code: diagnostic.code,
            line: diagnostic.location?.startLine,
            column: diagnostic.location?.startColumn,
            message: diagnostic.message,
            data: diagnostic.data
        }));
    }

    return [];
}

function codesOf(lines) {
    return diagnosticsOf(lines).map(({ code, line }) => `${code}@${line}`);
}

function loop(header) {
    return [header, "    escribir(i)"];
}

function stepOf(header) {
    return forLoopStep(parseSource(loop(header).join("\n")).ast.statements[0]);
}

test("las cuatro formas con pasos positivos no tienen diagnósticos", () => {
    for (const header of [
        "para i = 1 hasta 10",
        "para i = 10 bajahasta 1",
        "para i = 1 hasta 10 paso 3",
        "para i = 10 bajahasta 1 paso 3",
        "para i = 0 hasta 1 paso 0.25",
        "para i = 0 hasta 1 paso (+2)",
        "para i = 0 hasta 1 paso - -2",
        "para i = 0 hasta 100 paso 1e1"
    ]) {
        assert.deepEqual(codesOf(loop(header)), [], header);
    }
});

test("paso 0 se rechaza porque la variable nunca cambiaría", () => {
    const [diagnostic] = diagnosticsOf(loop("para i = 1 hasta 10 paso 0"));

    assert.equal(diagnostic.code, "CLRS_FOR_STEP_NOT_POSITIVE");
    assert.equal(diagnostic.line, 1);
    assert.equal(diagnostic.column, 26);
    assert.equal(
        diagnostic.message,
        "El paso del ciclo «para» debe ser un número mayor que cero. Con paso 0 la variable del ciclo nunca cambiaría."
    );
    assert.deepEqual(diagnostic.data, {
        kind: "for-step",
        reason: "not-positive",
        value: 0,
        descending: false
    });
});

test("un paso negativo con hasta sugiere bajahasta con la magnitud", () => {
    const [diagnostic] = diagnosticsOf(loop("para i = 10 hasta 1 paso -2"));

    assert.equal(diagnostic.code, "CLRS_FOR_STEP_NOT_POSITIVE");
    assert.equal(diagnostic.column, 26);
    assert.equal(
        diagnostic.message,
        "El paso del ciclo «para» debe ser un número mayor que cero. Para recorrer hacia abajo, usa «bajahasta» con «paso 2»."
    );
    assert.deepEqual(diagnostic.data, {
        kind: "for-step",
        reason: "not-positive",
        value: -2,
        descending: false
    });
});

test("un paso negativo con bajahasta recuerda que la dirección ya es descendente", () => {
    const [diagnostic] = diagnosticsOf(loop("para i = 10 bajahasta 1 paso -(0.5)"));

    assert.equal(diagnostic.code, "CLRS_FOR_STEP_NOT_POSITIVE");
    assert.equal(
        diagnostic.message,
        "El paso del ciclo «para» debe ser un número mayor que cero. «bajahasta» ya indica el recorrido descendente; escribe «paso 0.5»."
    );
    assert.equal(diagnostic.data.value, -0.5);
    assert.equal(diagnostic.data.descending, true);
});

test("paso -0 cuenta como cero", () => {
    const [diagnostic] = diagnosticsOf(loop("para i = 1 hasta 10 paso -0"));

    assert.equal(diagnostic.code, "CLRS_FOR_STEP_NOT_POSITIVE");
    assert.match(diagnostic.message, /Con paso 0/u);
});

test("un paso literal que no es número se rechaza y dice qué es", () => {
    const cases = [
        ["paso \"a\"", "una cadena", "string"],
        ["paso VERDAD", "un valor lógico", "boolean"],
        ["paso NULO", "nulo", "null"],
        ["paso [1, 2]", "un arreglo", "array"],
        ["paso (\"2\")", "una cadena", "string"]
    ];

    for (const [clause, description, literal] of cases) {
        const [diagnostic] = diagnosticsOf(loop(`para i = 1 hasta 10 ${clause}`));

        assert.equal(diagnostic.code, "CLRS_FOR_STEP_NOT_NUMBER", clause);
        assert.equal(
            diagnostic.message,
            `El paso del ciclo «para» debe ser un número mayor que cero, no ${description}.`,
            clause
        );
        assert.deepEqual(diagnostic.data, {
            kind: "for-step",
            reason: "not-number",
            literal,
            descending: false
        }, clause);
    }
});

test("un paso calculado no se juzga en la semántica", () => {
    assert.deepEqual(codesOf([
        "k = 0 - 2",
        "para i = 1 hasta 10 paso k",
        "    escribir(i)",
        "para j = 1 hasta 10 paso 2 - 2",
        "    escribir(j)"
    ]), []);
});

test("evaluateLiteralStep reconoce signos, paréntesis y literales", () => {
    assert.deepEqual(evaluateLiteralStep(stepOf("para i = 0 hasta 9 paso 3")), { kind: "number", value: 3 });
    assert.deepEqual(evaluateLiteralStep(stepOf("para i = 0 hasta 9 paso -(+3)")), { kind: "number", value: -3 });
    assert.deepEqual(evaluateLiteralStep(stepOf("para i = 0 hasta 9 paso ((0.5))")), { kind: "number", value: 0.5 });
    assert.deepEqual(evaluateLiteralStep(stepOf("para i = 0 hasta 9 paso -\"a\"")), { kind: "non-number", literal: "string" });
    assert.equal(evaluateLiteralStep(stepOf("para i = 0 hasta 9 paso n")), null);
    assert.equal(evaluateLiteralStep(stepOf("para i = 0 hasta 9 paso 1 + 1")), null);
});

test("el paso puede usar la variable del ciclo y variables visibles", () => {
    assert.deepEqual(codesOf([
        "salto = 2",
        "para i = 1 hasta 100 paso i",
        "    escribir(i)",
        "para j = 1 hasta 100 paso salto",
        "    escribir(j)"
    ]), []);
});

test("el paso no ve variables que sólo existen dentro del cuerpo", () => {
    assert.deepEqual(codesOf([
        "para i = 1 hasta 10 paso salto",
        "    salto = 2",
        "    escribir(i)"
    ]), ["CLRS_VARIABLE_OUT_OF_SCOPE@1"]);
});

test("el paso no puede usar una variable asignada después del ciclo", () => {
    assert.deepEqual(codesOf([
        "para i = 1 hasta 10 paso salto",
        "    escribir(i)",
        "salto = 2"
    ]), ["CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT@1"]);
});

test("el paso inválido se informa junto con otros errores semánticos", () => {
    assert.deepEqual(codesOf([
        "para i = 1 hasta 10 paso 0",
        "    escribir(desconocida)"
    ]), ["CLRS_FOR_STEP_NOT_POSITIVE@1", "CLRS_UNDEFINED_IDENTIFIER@2"]);
});

test("el editor muestra el diagnóstico del paso sobre la expresión y conserva sus datos", () => {
    const snapshot = new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost() {
            return null;
        }
    }).analyzeDocument({
        uri: "file:///paso.clrs",
        version: 1,
        getText: () => [
            "F(n)",
            "    para i = n bajahasta 0 paso -3",
            "        escribir(i)",
            "    retornar 0"
        ].join("\n")
    });
    const diagnostic = snapshot.diagnostics.find(item => item.code === "CLRS_FOR_STEP_NOT_POSITIVE");

    assert.ok(diagnostic, JSON.stringify(snapshot.diagnostics));
    assert.equal(diagnostic.phase, "semantic");
    assert.equal(diagnostic.severity, "error");
    assert.deepEqual(diagnostic.location, {
        startLine: 2,
        startColumn: 33,
        endLine: 2,
        endColumn: 34
    });
    assert.deepEqual(diagnostic.data, {
        kind: "for-step",
        reason: "not-positive",
        value: -3,
        descending: true
    });
});
