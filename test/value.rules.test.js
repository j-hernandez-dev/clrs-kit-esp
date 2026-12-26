import test from "node:test";
import assert from "node:assert/strict";

import { createValueRules, VALUE_RULES } from "../src/language/ValueRules.js";
import { runProgram } from "./support/ProgramRunner.js";

/**
 * Las reglas de los valores: cómo se escriben, cómo se unen, cómo se copian y qué
 * posiciones tienen. El programa, el depurador y las pruebas usan esta misma fuente.
 */

const { add, copy, readCell, readItem, toText, write, writeCell, writeItem } = VALUE_RULES;

/** Un arreglo con posiciones a las que nunca se asignó un valor. */
const withGaps = positions => Object.assign([], positions);

test("las reglas son autocontenidas: su fuente funciona sola", () => {
    const rules = new Function(`return (${createValueRules.toString()})();`)();

    assert.deepEqual(Object.keys(rules), Object.keys(VALUE_RULES));
    assert.equal(rules.write([true, null, "a"]), "[VERDAD, NULO, \"a\"]");
});

test("cada valor se escribe como en CLRS", () => {
    function $clrs$0$f$53756d6172() {}
    const cyclic = [1];
    cyclic.push(cyclic);

    for (const [value, text] of [
        [null, "NULO"], [undefined, "NULO"], [true, "VERDAD"], [false, "FALSO"],
        [-0, "0"], [1.5, "1.5"], [1e21, "1e+21"],
        ["", "\"\""], ["a \"b\"\n\t", "\"a \\\"b\\\"\\n\\t\""], ["C:\\datos", "\"C:\\datos\""],
        [[], "[]"], [[1, "dos", false, [null]], "[1, \"dos\", FALSO, [NULO]]"], [withGaps({ 1: 1 }), "[NULO, 1]"],
        [$clrs$0$f$53756d6172, "[función Sumar]"], [() => {}, "[función]"], [cyclic, "[1, […]]"]
    ]) {
        assert.equal(write(value), text);
    }
    // Un texto suelto va sin comillas.
    assert.equal(toText("a \"b\""), "a \"b\"");
});

test("un arreglo se escribe completo, y una matriz que no cabe en una línea lleva una fila en cada una", () => {
    const long = Array.from({ length: 300 }, (_, index) => index);
    const row = Array.from({ length: 12 }, (_, index) => index + 100);

    assert.equal(write(long), `[${long.join(", ")}]`);
    assert.equal(write([[1, 2], [3, 4]]), "[[1, 2], [3, 4]]");
    assert.equal(write([row, row]), `[[${row.join(", ")}],\n [${row.join(", ")}]]`);
    assert.equal(write([[row, row], [[1], [2]]]), `[[[${row.join(", ")}],\n  [${row.join(", ")}]],\n [[1], [2]]]`);
});

test("«+» suma números y une textos con lo que se vería al escribirlos", () => {
    for (const [left, right, result] of [
        [1, 2, 3], ["a", 1, "a1"], ["Activo: ", true, "Activo: VERDAD"], ["", null, "NULO"],
        ["A = ", [1, [2]], "A = [1, [2]]"], [["a"], ["b"], "[\"a\"][\"b\"]"], [true, 1, 2], [null, 1, 1]
    ]) {
        assert.equal(add(left, right), result);
    }
});

test("una copia no comparte ningún nivel con el original", () => {
    const row = [1, [2]];
    const original = withGaps({ 0: row, 1: row, 2: "texto", 3: null, 5: row[1] });
    const result = copy(original);

    assert.deepEqual(result, original);
    assert.ok([result, result[0], result[0][1]].every(array => ![original, row, row[1]].includes(array)));
    // Lo que coincidía en el original coincide en la copia.
    assert.equal(result[0], result[1]);
    assert.equal(result[0][1], result[5]);

    const cyclic = [1];
    cyclic.push(cyclic);
    const loop = copy(cyclic);
    assert.ok(loop !== cyclic && loop[1] === loop);

    let list = null;
    for (let index = 0; index < 200000; index += 1) { list = [index, list]; }
    assert.equal(copy(list)[1][0], 199998);
    assert.deepEqual([copy("abc"), copy(null)], ["abc", null]);
});

test("una posición sin valor es NULO y sólo se escribe en arreglos que ya existen", () => {
    const array = [1, [2, 3]];

    assert.deepEqual([readItem(array, 0, "A"), readItem(array, 9, "A"), readItem("hola", 1, "s"), readItem("hola", 9, "s")], [1, null, "o", null]);
    assert.deepEqual([readCell(array, [1, 1], "A"), readCell(array, [1, 9], "A"), readCell(["ab"], [0, 1], "A")], [3, null, "b"]);
    writeItem(array, 3, "x", "A");
    writeCell(array, [1, 0], 9, "A");
    assert.deepEqual(array, withGaps({ 0: 1, 1: [9, 3], 3: "x" }));
    assert.equal(readItem(array, 2, "A"), null);
});

const message = action => {
    try { return `sin error: ${action()}`; } catch (error) {
        assert.equal(error.name, "CLRSUserError");
        return error.message;
    }
};

test("el error de un índice lo muestra, y dice cómo corregirlo si se puede", () => {
    const rule = "El índice de «A» debe ser un número entero";

    for (const [index, text] of [
        [-1, `${rule} mayor o igual que cero, y es -1.`],
        [0.5, `${rule} mayor o igual que cero, y es 0.5. Para obtener un entero de una división, usa «Piso».`],
        [NaN, `${rule} mayor o igual que cero, y es NaN.`],
        [Infinity, "El índice Infinity de «A» es demasiado grande para un arreglo."],
        [2 ** 32, "El índice 4294967296 de «A» es demasiado grande para un arreglo."],
        ["1", `${rule}, y es una cadena. Conviértela con «ANumero».`],
        ["uno", `${rule}, y es una cadena.`],
        [true, `${rule}, y es un valor lógico.`],
        [null, `${rule}, y es NULO.`],
        [[0], `${rule}, y es un arreglo.`]
    ]) {
        assert.equal(message(() => readItem([1], index, "A")), text);
        assert.equal(message(() => writeItem([1], index, 5, "A")), text);
    }
    assert.match(message(() => readItem("hola", -1, "A")), /y es -1/u);
});

test("el error de algo que no es un arreglo dice qué es y qué hacer", () => {
    const create = "Para guardar valores por posición, crea antes el arreglo con «A = []».";
    function $clrs$0$f$46() {}

    for (const [value, reading, writing] of [
        [null, "«A» vale NULO y no tiene posiciones. Crea antes el arreglo con «A = []».", null],
        [5, "«A» contiene un número y no tiene posiciones. Sólo se leen posiciones de arreglos y cadenas.",
            `«A» contiene un número y no tiene posiciones. ${create}`],
        [true, "«A» contiene un valor lógico y no tiene posiciones. Sólo se leen posiciones de arreglos y cadenas.",
            `«A» contiene un valor lógico y no tiene posiciones. ${create}`],
        [$clrs$0$f$46, "«A» es una función y no tiene posiciones. Para usar lo que devuelve, llámala y guarda el resultado en una variable.", null]
    ]) {
        assert.equal(message(() => readItem(value, 0, "A")), reading);
        assert.equal(message(() => writeItem(value, 0, 1, "A")), writing ?? reading);
    }
    assert.equal(message(() => writeItem("hola", 0, "H", "s")),
        "«s» es una cadena y sus caracteres no se pueden cambiar. Crea otra cadena, por ejemplo con «Reemplazar» o uniendo partes con «+».");
    // En una matriz, el error es de la fila que falta.
    assert.equal(message(() => writeCell([[1]], [1, 0], 5, "M")), "«M[1]» vale NULO y no tiene posiciones. Crea antes el arreglo con «M[1] = []».");
    assert.equal(message(() => readCell([[1]], [0, 0, 2], "M")), "«M[0][0]» contiene un número y no tiene posiciones. Sólo se leen posiciones de arreglos y cadenas.");
});

test("un objeto de JavaScript conserva sus propias reglas", () => {
    const record = { nombre: "Ana" };

    assert.equal(readItem(record, "nombre", "p"), "Ana");
    assert.equal(readItem(record, "edad", "p"), null);
    writeItem(record, "edad", 30, "p");
    assert.equal(readCell({ record }, ["record", "edad"], "p"), 30);
    assert.equal(readItem(Buffer, "name", "Buffer"), "Buffer");
});

test("las funciones de la biblioteca explican qué necesitan", async () => {
    const calls = [
        ["Longitud(NULO)", "«Longitud» necesita una cadena o un arreglo, y recibió NULO."],
        ["Longitud(5)", "«Longitud» necesita una cadena o un arreglo, y recibió un número."],
        ["Suma(\"abc\")", "«Suma» necesita un arreglo, y recibió una cadena."],
        ["Agregar(NULO, 1)", "«Agregar» necesita un arreglo, y recibió NULO."],
        ["AMayusculas(VERDAD)", "«AMayusculas» necesita una cadena, y recibió un valor lógico."],
        ["LeerArchivo(NULO)", "«LeerArchivo» necesita una cadena, y recibió NULO."],
        ["LanzarError([1, VERDAD])", "[1, VERDAD]"],
        ["LanzarError(NULO)", "El programa se detuvo con «LanzarError», sin un mensaje."]
    ];
    const { lines, error } = await runProgram([
        "incluir \"clrs.lib.std\"", "incluir \"clrs.lib.tst\"",
        ...calls.flatMap(([call], index) => [`Caso${index}()`, `    retornar ${call}`]),
        ...calls.map((_, index) => `escribir AfirmarError(Caso${index}, [])`)
    ].join("\n"));

    assert.equal(error, "");
    assert.deepEqual(lines, calls.map(([, text]) => text));
});

test("la biblioteca trata igual una posición sin valor y NULO, y escribe los valores de CLRS", async () => {
    const { lines, error } = await runProgram([
        "incluir \"clrs.lib.std\"",
        "A = [3]", "A[2] = 1",
        "escribir Contiene(A, NULO), IndiceDe(A, NULO), Unir(A, \"-\"), Mediana(A), Longitud(A), Suma(A)",
        "escribir ACadena([VERDAD, NULO]) + ACadena(FALSO), Unir([VERDAD, [1]], \" \"), Contiene(\"VERDAD\", VERDAD)",
        // En JavaScript, «$&» y «$1» no son un texto cualquiera.
        "escribir Reemplazar(\"cuesta X\", \"X\", \"$& $1 $$\")",
        "escribir EsCadenaNumerica(\" 7 \"), EsCadenaNumerica(7), EsCadenaNumerica(VERDAD), EsCadenaNumerica(NULO), EsCadenaNumerica([5])",
        "M = [[1, 2], [3]]", "B = Copiar(M)", "C = M", "M[0][0] = 9", "escribir B, C",
        "escribir \"%d de %s\", 5, \"x\""
    ].join("\n"));

    assert.equal(error, "");
    assert.deepEqual(lines, [
        "VERDAD 1 3-NULO-1 1 3 4", "[VERDAD, NULO]FALSO VERDAD [1] VERDAD", "cuesta $& $1 $$",
        "VERDAD VERDAD FALSO FALSO FALSO", "[[1, 2], [3]] [[9, 2], [3]]", "%d de %s 5 x"
    ]);
});
