import test from "node:test";
import assert from "node:assert/strict";

import { describeTestName, isTestFile, isTestFunction } from "../src/standard-library/testing/TestConventions.js";

test("el nombre decide qué es un archivo de pruebas y qué es una prueba", () => {
    assert.deepEqual(["orden.prueba.clrs", "C:\\p\\a.prueba.clrs", "orden.clrs", "prueba.clrs", "a.prueba.clrs.txt", null, undefined]
        .map(isTestFile), [true, true, false, false, false, false, false]);
    assert.deepEqual(["ProbarOrden", "Probar2", "Probar", "Probarla", "probarOrden", "Probar_orden", "Orden"].map(isTestFunction),
        [true, true, false, false, false, false, false]);
});

test("una prueba se lee como una frase", () => {
    for (const [name, title] of [
        ["ProbarConRepetidos", "Con repetidos"], ["ProbarOrdenar", "Ordenar"], ["Probar2Numeros", "2 numeros"],
        ["ProbarLeerCSV", "Leer CSV"], ["ProbarCSVVacio", "CSV vacio"], ["ProbarMenorOIgual", "Menor o igual"],
        ["ProbarArregloA", "Arreglo A"], ["ProbarA", "A"], ["ProbarSuma_deDos", "Suma de dos"]
    ]) {
        assert.equal(describeTestName(name), title);
    }
});
