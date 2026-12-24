import assert from "node:assert/strict";
import test from "node:test";

import { describeDiagramInsertion } from "../frontend/src/editor/DiagramInsertionPlacement.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { getDiagramEdges } from "../src/diagram/model/DiagramEditableIdentity.js";
import { parseSource } from "../src/language/LanguageFrontend.js";

const describe = source => {
    const diagram = build(parseSource(source).ast);

    return getDiagramEdges(diagram).filter(({ identity }) => identity.editable).map(edge => describeDiagramInsertion(diagram, edge));
};

test("una sola frase dice dónde quedará la figura en cada flecha", () => {
    assert.deepEqual(describe(`Ordenar(A, n)
    x = 1
    si x > 0
        k = 2
        escribir k
    sino si x < 0
        k = 3
    mientras x < 5
        x = x + 1
    para i = 1 hasta n
        z = i
    retornar x
`), [
        "Se insertará al inicio de Ordenar, antes de «x = 1».",
        "Se insertará en Ordenar, entre «x = 1» y «si x > 0».",
        "Se insertará al inicio de la rama Sí de «x > 0», antes de «k = 2».",
        "Se insertará en la rama Sí de «x > 0», entre «k = 2» y «Salida k».",
        "Se insertará al final de la rama Sí de «x > 0», después de «Salida k».",
        "Se insertará al inicio de la rama Sí de «x < 0», antes de «k = 3».",
        "Se insertará en la rama No de «x < 0», que todavía no tiene instrucciones.",
        "Se insertará al final de la rama Sí de «x < 0», después de «k = 3».",
        "Se insertará en Ordenar, entre «si x > 0» y «mientras x < 5».",
        "Se insertará al inicio del ciclo «mientras x < 5», antes de «x = x + 1».",
        "Se insertará en Ordenar, entre «mientras x < 5» y «para i = 1 hasta n».",
        "Se insertará al final del ciclo «mientras x < 5», después de «x = x + 1».",
        "Se insertará al inicio del ciclo «para i = 1 hasta n», antes de «z = i».",
        "Se insertará en Ordenar, entre «para i = 1 hasta n» y «Retornar x».",
        "Se insertará al final del ciclo «para i = 1 hasta n», después de «z = i».",
        "Se insertará en el flujo global, que todavía no tiene instrucciones."
    ]);
});

test("fuera de una función se habla del programa, y Fin no es una instrucción", () => {
    assert.deepEqual(describe("a = 1\n"), [
        "Se insertará al inicio del programa, antes de «a = 1».", "Se insertará al final del programa, después de «a = 1»."
    ]);
    assert.deepEqual(describe(""), ["Se insertará en el programa, que todavía no tiene instrucciones."]);
    assert.equal(describe("F()\n    escribir 1\n").includes("Se insertará al final de F, después de «Salida 1»."), true);
});

test("un texto largo se acorta", () => {
    const [text] = describe(`nombre = "${"a".repeat(200)}"\n`);

    assert.match(text, /antes de «nombre = "a+…»\.$/u);
    assert.ok(text.length < 110);
});
