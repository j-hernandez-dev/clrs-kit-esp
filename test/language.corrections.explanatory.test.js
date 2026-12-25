import test from "node:test";
import assert from "node:assert/strict";

import {
    CLRSCorrectionExplanationPlanner
} from "../src/language/corrections/index.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";

test("explica una variable no definida sin elegir su valor inicial", () => {
    const sourceCode = [
        "Principal()",
        "    escribir total"
    ].join("\n");
    const plans = explainSource(
        sourceCode
    );

    assert.equal(plans.length, 1);
    assert.equal(
        plans[0].correctionId,
        "initialize-undefined-variable"
    );
    assert.equal(
        plans[0].title,
        "Explicar cómo inicializar «total»"
    );
    assert.match(
        plans[0].explanation.summary,
        /no puede elegir un valor inicial/u
    );
    assert.match(
        plans[0].explanation.guidance[2],
        /no siempre debe ser cero/u
    );
    assert.deepEqual(
        plans[0].edits,
        []
    );
});

test("distingue una función no definida y explica su declaración", () => {
    const sourceCode = [
        "Principal()",
        "    resultado = CALCULA(10)"
    ].join("\n");
    const plans = explainSource(
        sourceCode
    );

    assert.equal(plans.length, 1);
    assert.equal(
        plans[0].correctionId,
        "create-undefined-function"
    );
    assert.equal(
        plans[0].title,
        "Explicar cómo crear «CALCULA»"
    );
    assert.match(
        plans[0].explanation.summary,
        /no determina por sí sola los parámetros/u
    );
    assert.deepEqual(
        plans[0].edits,
        []
    );
});

test("un encabezado sin instrucciones se explica como una declaración sin terminar", () => {
    const guidance = sourceCode => explainSource(sourceCode)[0].explanation.guidance[0];

    assert.match(guidance("Medir(datos, n)\n    // Falta escribirla"), /escribe sus instrucciones debajo, con sangría/u);
    // Una llamada con valores, o dentro de otra instrucción, no puede ser una declaración.
    assert.doesNotMatch(guidance("Medir(1)"), /sangría/u);
    assert.doesNotMatch(guidance("x = Medir()"), /sangría/u);
});

test("la clasificación depende del código y no del texto diagnóstico", () => {
    const sourceCode = [
        "Principal()",
        "    dato = DESCONOCIDA ()"
    ].join("\n");
    const realDiagnostic =
        new LanguageDiagnosticsService()
            .diagnose(sourceCode)[0];
    const plans =
        new CLRSCorrectionExplanationPlanner()
            .planExplanatoryCorrections({
                sourceCode,
                diagnostic: {
                    ...realDiagnostic,
                    message:
                        "Mensaje deliberadamente diferente."
                }
            });

    assert.deepEqual(
        plans.map(
            plan => plan.correctionId
        ),
        ["create-undefined-function"]
    );
});

test("no duplica la acción segura de igualdad como explicación", () => {
    const plans =
        new CLRSCorrectionExplanationPlanner()
            .planExplanatoryCorrections({
                sourceCode: [
                    "Principal()",
                    "    si dato = 1",
                    "        escribir dato"
                ].join("\n"),
                diagnostic: {
                    code:
                        "CLRS_PARSER_ERROR",
                    phase: "parser",
                    location: location(2, 5)
                }
            });

    assert.deepEqual(plans, []);
});

test("los planes explicativos son inmutables y nunca son preferentes", () => {
    const plans = explainSource([
        "Principal()",
        "    escribir dato"
    ].join("\n"));

    assert.equal(
        Object.isFrozen(plans),
        true
    );
    assert.equal(
        Object.isFrozen(plans[0]),
        true
    );
    assert.equal(
        Object.isFrozen(
            plans[0].explanation
                .guidance
        ),
        true
    );
    assert.equal(
        plans[0].preferred,
        false
    );
});

function explainSource(sourceCode) {
    const diagnostics =
        new LanguageDiagnosticsService()
            .diagnose(sourceCode);

    return new CLRSCorrectionExplanationPlanner()
        .planExplanatoryCorrections({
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
