import test from "node:test";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import { compileProgram, runProgram } from "./support/ProgramRunner.js";

/** Qué dice un programa cuando falla y dónde, y cuándo espera a otra función. */

const STD = "incluir \"clrs.lib.std\"\n";

async function failuresOf(cases) {
    const results = await Promise.all(cases.map(([source, , options]) => runProgram(source, options)));

    return results.map(({ status, error }) => {
        assert.equal(status, 70, error);
        return error.replace(/^✕ Error de ejecución\n\n {2}/u, "").split("\n  ");
    });
}

test("después de volver de una función, el error es de la línea que la llamó", async () => {
    const double = "Doble(n)\n    m = n * 2\n    retornar m\n";
    const cases = [
        [`${STD}${double}x = 0\nescribir Doble(1) + Longitud(x)`, "Línea 6, columna 1"],
        [`${STD}${double}x = 0\nsi Doble(1) > 0 y Longitud(x) > 0\n    escribir 1`, "Línea 6, columna 4"],
        // También si la función termina sin retornar, o espera a un archivo.
        [`${STD}Nada()\n    x = 1\nx = 0\nescribir Nada(), Longitud(x)`, "Línea 5, columna 1"],
        [`${STD}Hay()\n    m = ExisteArchivo("a")\n    retornar m\nx = 0\nescribir Hay(), Longitud(x)`, "Línea 6, columna 1"],
        // Un error de la función sigue siendo suyo.
        [`${STD}Medir(x)\n    m = 1\n    retornar Longitud(x)\nescribir Medir(5)`, "Línea 4, columna 5"]
    ];

    assert.deepEqual((await failuresOf(cases)).map(lines => lines.at(-1)), cases.map(([, place]) => place));
});

test("los errores de JavaScript se explican con los nombres del programa", async () => {
    const cases = [
        ["x = 5\nx(1)", ["«x» no es una función, así que no se puede llamar.", "Línea 2, columna 1"]],
        ["Aplicar(f)\n    retornar f(1)\nescribir Aplicar(3)", ["«f» no es una función, así que no se puede llamar.", "Línea 2, columna 5"]],
        // La variable aún no tiene valor mientras se calcula el primero.
        ["Ver()\n    retornar g\ng = Ver()", ["La variable «g» se usó antes de asignarle un valor.", "Línea 2, columna 5"]],
        ["F(n)\n    retornar F(n + 1)\nescribir F(0)",
            ["Una función se llamó a sí misma demasiadas veces. Revisa si la recursión tiene un caso que la termine.", "Línea 2, columna 5"]]
    ];

    assert.deepEqual(await failuresOf(cases), cases.map(([, lines]) => lines));
});

test("los errores de archivos dicen cuál es y qué pasó", async () => {
    const prepare = directory => mkdir(path.join(directory, "carpeta"));
    const cases = [
        [`${STD}EscribirArchivo("no/b.txt", "x")`, "No existe la carpeta de «no/b.txt».", { prepare }],
        [`${STD}CrearArchivo("no/b.txt")`, "No existe la carpeta de «no/b.txt».", { prepare }],
        [`${STD}escribir LeerArchivo("carpeta")`, "«carpeta» es una carpeta, no un archivo.", { prepare }]
    ];

    assert.deepEqual((await failuresOf(cases)).map(([message]) => message), cases.map(([, message]) => message));

    // Un archivo que no existe se lee vacío.
    const missing = await runProgram(`${STD}escribir [LeerArchivo("nada")], ExisteArchivo("nada"), PesoArchivo("nada")`);
    assert.deepEqual(missing.lines, ["[\"\"] FALSO 0"]);
});

test("un argumento que falta y una función que no retorna valen NULO", async () => {
    const { lines, error } = await runProgram([
        "F(a, b)", "    escribir a, b, b == NULO", "x = F(1)", "escribir x, F(2, 3)",
        "G(a)", "    si a > 0", "        retornar a", "escribir G(1), G(0)"
    ].join("\n"));

    assert.deepEqual([lines, error], [["1 NULO VERDAD", "2 3 FALSO", "NULO NULO", "1 NULO"], ""]);
});

test("sólo espera quien lee, usa archivos o llama a quien lo hace", async () => {
    const source = [
        "incluir \"clrs.lib.std\"",
        "Sumar(a, b)", "    retornar a + b",
        "Pedir()", "    n = 0", "    leer n", "    retornar n",
        "Doble()", "    retornar 2 * Pedir()",
        "Guardar(t)", "    EscribirArchivo(\"a\", t)",
        "Aplicar(f, x)", "    retornar f(x)",
        "Mitad(x)", "    retornar x / 2",
        "Par(n)", "    si n == 0", "        retornar VERDAD", "    retornar Impar(n - 1)",
        "Impar(n)", "    si n == 0", "        retornar FALSO", "    retornar Par(n - 1)",
        "Guardar(\"x\")", "escribir Sumar(1, 2), Doble(), Aplicar(Mitad, 5), Par(7)"
    ].join("\n");
    const code = compileProgram(source);
    const waits = name => new RegExp(`^async function \\$clrs\\$0\\$f\\$${Buffer.from(name).toString("hex")}\\(`, "mu").test(code);

    // `Aplicar` no sabe a qué función llama: puede ser una que espera.
    assert.deepEqual(["Sumar", "Pedir", "Doble", "Guardar", "Aplicar", "Mitad", "Par", "Impar"].filter(waits),
        ["Pedir", "Doble", "Guardar", "Aplicar"]);
    assert.deepEqual((await runProgram(source, { input: "4\n" })).lines, ["> 3 8 2.5 FALSO"]);
});
