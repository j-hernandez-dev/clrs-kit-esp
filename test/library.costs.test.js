import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { StandardFunctionName } from "../src/standard-library/LibraryNames.js";
import { AMOUNT_INPUTS, ARRAY_INPUTS, contrastExtremes, SIZE_INPUTS, TEXT_INPUTS } from "./support/ExtremeCases.js";

/**
 * El costo de cada función de la biblioteca estándar, contra lo que trabaja al ejecutarse. Ninguna entrada puede costar más que el
 * peor caso ni menos que el mejor, y alguna los alcanza. Con dos costos, el primero es el del mejor caso.
 */

const ARRAY = { header: "F(A[], x)", plan: ARRAY_INPUTS };
const TEXT = { header: "F(s, t)", plan: TEXT_INPUTS };
const NUMBER = { header: "F(n)", plan: SIZE_INPUTS };
/** Dos cantidades: una cadena de `n` letras y otra de `m`, o lo que se repite. */
const AMOUNTS = { header: "F(n, m)", plan: AMOUNT_INPUTS };
const S = 'Repetir("a", n)';
const T = 'Repetir("b", m)';

/** Las que llaman a otra. */
const RECEIVED = `Doble(x)
    retornar 2 * x
Menor(x)
    retornar x < 4
Suma(a, x)
    retornar a + x
`;

const CASES = [
    [ARRAY, "Θ(1)", ["Longitud(A)", "EsVacia(A)", "Agregar(A, x)", "Ultimo(A)", "ExtraerUltimo(A)", "Insertar(A, Longitud(A), x)", "Insertar(A, -1, x)",
        "Eliminar(A, -1)", "Rellenar(A, x, 5)", "TipoDe(A)", "EsArreglo(A)", "Subcadena(A, 0, 3)"]],
    [ARRAY, "Θ(n)", ["Insertar(A, 0, x)", "Eliminar(A, 0)", "Copiar(A)", "Invertir(A)", 'Unir(A, ", ")', "DecodificarUTF8(Rellenar([], 65, Longitud(A)))",
        "Mapear(A, Doble)", "Mapear(A, Absoluto)", "Filtrar(A, Menor)", "Reducir(A, Suma, 0)", "Intentar(Invertir, [A])"]],
    [ARRAY, "Θ(1) │ Θ(n)", ["IndiceDe(A, x)", "Contiene(A, x)", "UltimoIndiceDe(A, x)"]],
    [ARRAY, "O(n)", ["Insertar(A, x, 1)", "Eliminar(A, x)", "Subcadena(A, 0, x)", "Alguno(A, Menor)", "Todos(A, Menor)", "IndiceSi(A, Menor)"]],
    [ARRAY, "O(n log n)", ["Ordenar(A)", "BuscarBinario(Ordenar(A), x)", "Intentar(Ordenar, [A])"]],
    [TEXT, "Θ(1)", ["Longitud(s)", "EsVacia(s)", "CaracterEn(s, 3)", "Subcadena(s, 0, 3)", 'EmpiezaCon(s, "ab")', 'TerminaCon(s, "ab")', "EsCadena(s)", "ACadena(s)", "ANumero(s)"]],
    [TEXT, "Θ(n)", ["Copiar(s)", "Subcadena(s, 1, Longitud(s))", "AMayusculas(s)", "AMinusculas(s)", "Recortar(s)", "RecortarInicio(s)", "RecortarFin(s)",
        'Reemplazar(s, t, "xy")', 'ReemplazarPrimero(s, t, "xy")', "Dividir(s, t)", "Lineas(s)", 'Comparar(s, "b")', "EsCadenaNumerica(s)", "LeerEnteroEnBase(s, 2)", "CodificarUTF8(s)"]],
    [TEXT, "O(n)", ["IndiceDe(s, t)", "Contiene(s, t)", "UltimoIndiceDe(s, t)", "EmpiezaCon(s, s)", "TerminaCon(t, s)"]],
    [TEXT, "O(n^2)", ['Reemplazar(s, "a", s)']],
    [NUMBER, "Θ(1)", [
        ...["Absoluto", "Redondear", "Piso", "Techo", "Truncar", "RaizCuadrada", "RaizCubica", "Exponencial", "LogaritmoN", "Logaritmo10", "Logaritmo2", "Seno", "Coseno",
            "Tangente", "Arcoseno", "Arcocoseno", "Arcotangente", "SenoHiperbolico", "CosenoHiperbolico", "TangenteHiperbolica", "ArcosenoHiperbolico",
            "ArcocosenoHiperbolico", "ArcotangenteHiperbolica", "ARadianes", "AGrados", "EsNumero", "EsLogico", "EsEntero", "EsFinito", "ALogico", "CaracterDeCodigo", "EscribirError"]
            .map(name => `${name}(n)`),
        "Minimo(n, 3)", "Maximo(n, 3)", "Arcotangente2(n, 3)", "PI()", "E()", "Aleatorio(0, n)", "Formatear(n, 2)", "ACadenaEnBase(n, 2)", 'CodigoDeCaracter("A")',
        'Asegurar(n > 0, "no")', "ObtenerError()", 'Intentar(LanzarError, ["no"])'
    ]],
    [NUMBER, "Θ(n)", ["Rellenar([], 0, n)", "BuscarBinario(Rellenar([], 1, n), 1)"]],
    [AMOUNTS, "Θ(n + m)", [`Comparar(${S}, ${T})`, `RellenarInicio(${S}, m, "-")`, `RellenarFin(${S}, m, "-")`, `ReemplazarPrimero(${S}, "a", ${T})`]],
    [AMOUNTS, "Θ(n m)", [`Repetir(${S}, m)`, "Rellenar([], Rellenar([], 0, m), n)"]],
    [AMOUNTS, "O(n m)", [`Reemplazar(${S}, "a", ${T})`, `Reemplazar(${S}, "", ${T})`]]
];

/** Las de archivos, con uno que mide siempre lo mismo. De las que lo leen entero no se sabe lo que cuestan: depende de lo que mida. */
const FILE_CASES = [
    ["Θ(1)", ["ExisteArchivo(ORIGEN)", "PesoArchivo(ORIGEN)", "UltimaModificacion(ORIGEN)", "CrearArchivo(DESTINO)", "EliminarArchivo(DESTINO)"]],
    ["Θ(n)", ["SobrescribirArchivo(DESTINO, s)", "AnexarTexto(DESTINO, s)"]],
    ["?", ["LeerArchivo(ORIGEN)", "LeerBytes(ORIGEN)", "CopiarArchivo(ORIGEN, DESTINO)", "MoverArchivo(ORIGEN, DESTINO)"]]
];

/** Siempre terminan antes, así que no dan un resultado que medir. */
const ENDING = ["LanzarError", "TerminarPrograma"];

const program = (header, call) => `incluir "clrs.lib.std"\n${RECEIVED}${header}\n    x = ${call}\n`;

async function check({ header, plan }, expected, call) {
    const { text, checked, findings } = await contrastExtremes(program(header, call), plan);

    assert.equal(text, expected, call);
    assert.deepEqual(findings, [], call);
    assert.equal(checked > 0, expected !== "?", call);
}

for (const [input, expected, calls] of CASES) {
    test(`${expected} con ${input.header}`, async () => {
        for (const call of calls) { await check(input, expected, call); }
    });
}

test("los archivos cuestan lo que se escribe en ellos", async () => {
    const folder = mkdtempSync(path.join(os.tmpdir(), "clrs-costos-"));
    const quoted = name => `"${path.join(folder, name).replaceAll("\\", "/")}"`;

    try {
        writeFileSync(path.join(folder, "origen.txt"), "hola");
        for (const [expected, calls] of FILE_CASES) {
            for (const call of calls) { await check(TEXT, expected, call.replace("ORIGEN", quoted("origen.txt")).replace("DESTINO", quoted("destino.txt"))); }
        }
        await check({ header: "F(A[], x)", plan: BYTE_INPUTS }, "Θ(n)", `EscribirBytes(${quoted("destino.txt")}, A)`);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});

const BYTE_INPUTS = { ...ARRAY_INPUTS, series: [{ ...ARRAY_INPUTS.series[0], inputs: size => [[Array.from({ length: size }, (_, index) => index), 0]] }] };

test("están las 106 funciones", () => {
    const calls = [...CASES.flatMap(([, , items]) => items), ...FILE_CASES.flatMap(([, items]) => items), "EscribirBytes()"];
    const checked = new Set([...calls.map(call => call.match(/^\w+/u)[0]), ...ENDING]);

    assert.deepEqual([...checked].sort(), Object.values(StandardFunctionName).sort());
    assert.equal(checked.size, 106);
});
