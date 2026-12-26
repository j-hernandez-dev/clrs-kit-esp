import test from "node:test";
import assert from "node:assert/strict";

import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { analyzeSource } from "./support/ComplexityConclusions.js";

/*
 * El resultado no depende de los nombres: cada programa se analiza con un nombre
 * que significa algo dentro del motor (o en JavaScript) y con otro corriente que
 * ordena igual.
 */
function conclusions(source, name) {
    return Object.entries(analyzeSource(source))
        .map(([functionName, { text }]) => `${functionName}: ${text}`.replaceAll(name, "·"))
        .join("\n");
}

function renamed(source, from, to) {
    return source.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${from}(?![\\p{L}\\p{N}_])`, "gu"), to);
}

test("una variable puede llamarse como una propiedad de los objetos de JavaScript", () => {
    const programs = {
        "insertion-sort": ["A", "i"],
        "ordered-triples": ["n", "i"],
        "recursive-gcd": ["b"],
        "merge-sort": ["A"],
        "halving-to-one": ["n"]
    };

    for (const [id, names] of Object.entries(programs)) {
        const { source } = complexityReferenceCatalog.find(entry => entry.id === id);

        for (const name of names) {
            assert.notEqual(renamed(source, name, "x"), source, `${id} usa ${name}`);

            for (const [special, plain] of [["constructor", "constructox"], ["__proto__", "__protp__"]]) {
                assert.equal(
                    conclusions(renamed(source, name, special), special),
                    conclusions(renamed(source, name, plain), plain),
                    `${id}: ${name} → ${special}`
                );
            }
        }
    }
});

test("una función puede llamarse como un costo o una operación del motor", () => {
    // Cuesta Θ(n) y vale n(n + 1)/2: usarla de límite no puede costar Θ(n).
    const program = name => [
        "AREA(n)", "    retornar 1",
        `${name}(n)`, "    s = 0", "    para i = 1 hasta n", "        s = s + i", "    retornar s",
        "F(n)", `    para i = 1 hasta ${name}(n)`, "        escribir i"
    ].join("\n");
    const expected = conclusions(program("VALOR"), "VALOR");

    assert.match(expected, /·: Θ\(n\)\nF: \?/u);

    // «TAREA» era el costo de AREA; las demás, operaciones y medidas internas.
    for (const name of ["TAREA", "TF", "floor", "ceil", "max", "salida", "celdas", "anchoFila", "longitudesFilas"]) {
        assert.equal(conclusions(program(name), name), expected, name);
    }
});

test("el máximo y el mínimo se reconocen por lo que hace la función, no por su nombre", () => {
    const limit = (name, body, call = `${name}(n, m)`) => analyzeSource([
        `${name}(a, b)`, ...body.map(line => `    ${line}`),
        "F(n, m)", `    para i = 1 hasta ${call}`, "        escribir i"
    ]).F.text;
    const greater = ["si a > b", "    retornar a", "retornar b"];
    const smaller = ["si a < b", "    retornar a", "retornar b"];

    for (const name of ["max", "elige"]) {
        assert.equal(limit(name, greater), "Θ(n + m)", name);
        assert.equal(limit(name, smaller), "Θ(min(n, m))", name);
        assert.equal(limit(name, greater, `${name}(n * n, m)`), "Θ(n^2 + m)", name);
        // Devolver una de las dos sin compararlas no dice cuál.
        assert.match(limit(name, ["si a > 5", "    retornar a", "retornar b"]), /^\?/u, name);
    }

    // El mayor de un arreglo depende de sus datos.
    const largest = analyzeSource([
        "max(A[], n)", "    m = A[0]", "    para i = 1 hasta n - 1", "        si A[i] > m", "            m = A[i]",
        "    retornar m",
        "F(A[], n)", "    k = max(A, n)", "    para i = 0 hasta k", "        escribir i"
    ]);

    assert.match(largest.F.text, /^\?/u);
});
