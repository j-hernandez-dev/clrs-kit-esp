import assert from "node:assert/strict";
import test from "node:test";

import { analyzeSource, withoutCodes } from "./support/ComplexityConclusions.js";
import { MEMORY_FAMILIES } from "./support/RandomMemoryPrograms.js";

/** El costo de los programas con estructuras que van dentro de otras: `nacimiento: Fecha`. */

const STRUCTURE = /^([A-Z]\w*)\n((?: {4}\w+: \w+\n)+)/gmu;

/** El mismo programa con todos los campos de cada estructura en otra que lleva dentro: `v.datos` pasa a ser `v.parte.datos`. */
function nest(source) {
    const fields = [...source.matchAll(STRUCTURE)].flatMap(([, , lines]) => lines.trim().split("\n").map(line => line.trim().split(":")[0]));

    if (fields.length === 0) { return { source, rename: text => text }; }

    const places = new RegExp(String.raw`\.(${[...new Set(fields)].join("|")})\b(?!\()`, "gu");

    return {
        source: source.replace(places, ".parte.$1").replace(STRUCTURE, (_, name, lines) => `Parte${name}\n${lines}\n${name}\n    parte: Parte${name}\n`),
        rename: text => text.replace(places, ".parte.$1")
    };
}

for (const family of MEMORY_FAMILIES) {
    test(`llevar los campos en una estructura de dentro no cambia el costo: ${family.title}`, () => {
        for (let seed = 1; seed <= 20; seed += 1) {
            const { source } = family.generate(seed);
            const nested = nest(source);
            const conclusions = program => Object.fromEntries(Object.entries(analyzeSource(program)).map(([name, { text }]) => [name, withoutCodes(text)]));

            assert.deepEqual(
                conclusions(nested.source),
                Object.fromEntries(Object.entries(conclusions(source)).map(([name, text]) => [name, nested.rename(text)])),
                `Semilla ${seed}\n${nested.source}`
            );
        }
    });
}

const HEADER = `incluir "clrs.lib.mem"
Vector
    cantidad: Entero32
    datos: Puntero
Lista
    cabeza: Puntero
Caja
    vector: Vector
    lista: Lista
    peso: Real64
`;

const costOf = source => withoutCodes(analyzeSource(HEADER + source).F.text);

test("la medida de lo que va dentro es una más de la función", () => {
    for (const [source, expected] of [
        ["F(c)\n    para i = 1 hasta c.vector.cantidad\n        escribir c.vector.datos[i]", "Θ(c.vector.cantidad)"],
        // Con un puntero a esa parte también se sabe de quién es.
        ["Contar(v)\n    para i = 1 hasta v.cantidad\n        escribir i\nF(c)\n    Contar(c.vector)", "Θ(c.vector.cantidad)"],
        ["Vector.Contar()\n    para i = 1 hasta este.cantidad\n        escribir i\nF(c)\n    c.vector.Contar()\n    c.vector.Contar()", "Θ(c.vector.cantidad)"],
        ["F(cajas, n, x)\n    para i = 0 hasta n - 1\n        si cajas[i].vector.cantidad == x\n            retornar i\n    retornar -1", "Θ(1) │ Θ(n)"],
        ["F(n)\n    c = Reservar(Caja)\n    c.vector.cantidad = n\n    para i = 1 hasta c.vector.cantidad\n        escribir i", "Θ(n)"]
    ]) {
        assert.equal(costOf(`${source}\n`), expected, source);
    }
});

test("si puede cambiar por otro camino, no se afirma nada", () => {
    const count = "    para i = 1 hasta c.vector.cantidad\n        para j = 1 hasta n\n            escribir j\n";
    const helpers = "Vector.Cambiar(k)\n    este.cantidad = k\nCambiar(v, k)\n    v.cantidad = k\n";

    for (const line of [
        "v = c.vector\n    v.cantidad = 1", "c.vector.Cambiar(1)", "Cambiar(c.vector, 1)", "Cambiar(Direccion(c.vector), 1)", "c = d",
        "CopiarMemoria(c.vector, d.vector, 1)", "a = Direccion(c.vector.cantidad)\n    *a = 1", "(*Direccion(c.vector)).cantidad = 1"
    ]) {
        assert.equal(costOf(`${helpers}F(c, d, n)\n    ${line}\n${count}`), "?", line);
    }
});

test("liberar un bloque libera también lo que cuelga de lo que lleva dentro", () => {
    const helpers = "Nueva()\n    c = ReservarConPropiedad(Caja)\n    c.lista.cabeza = NULO\n    retornar c\n" +
        "Llenar(c)\n    c.lista.cabeza = ReservarConPropiedad(Caja)\n";

    for (const [source, expected] of [
        // De fuera no se sabe cuánto cuelga.
        ["F(cajas)\n    c = Transferir(cajas[0])\n    Liberar(c)", "?"],
        // Con el campo vacío, es uno solo.
        ["F(cajas)\n    c = Transferir(cajas[0])\n    x = Transferir(c.lista.cabeza)\n    cajas[0] = Transferir(x)", "?"],
        ["F(c)\n    d = Nueva()\n    d.peso = 2", "Θ(1)"],
        // Lo que tenía no se conoce sin mirar quién la llama.
        ["F(c)\n    d = Nueva()\n    Llenar(PrestarMutable(d))", "?"]
    ]) {
        assert.equal(costOf(`${helpers}Guardar(cajas)\n    cajas[0] = Nueva()\n${source}\n`), expected, source);
    }
});
