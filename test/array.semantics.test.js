import test from "node:test";
import assert from "node:assert/strict";

import { BreakpointExpressionCompiler } from "../extension/debug/BreakpointExpressionCompiler.js";
import { buildRuntimeDebugger } from "../src/compiler/runtime/source/RuntimeDebugSource.js";
import { buildRuntimeValues } from "../src/compiler/runtime/source/RuntimeValueSource.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { runProgram } from "./support/ProgramRunner.js";

/**
 * Qué se puede hacer con `A[i]`: el editor avisa de lo que falla siempre y el resto se
 * comprueba al ejecutar, con el mismo mensaje en el programa, en las pruebas y en el
 * depurador. Los mensajes completos están en `value.rules.test.js`.
 */

const STD = "incluir \"clrs.lib.std\"\n";
const diagnose = source => new LanguageDiagnosticsService().diagnose(source)
    .map(({ code, message, location }) => `${location.startLine}:${location.startColumn} ${code} ${message}`);
const program = (...lines) => lines.join("\n");

test("escribir en una posición no crea el arreglo", () => {
    for (const [source, name, place] of [
        ["A[0] = 1", "A", "1:1"],
        ["para i = 0 hasta 3\n    A[i] = i\n    escribir A", "A", "2:5"],
        ["F()\n    M[0][1] = 1\n    retornar M\nescribir F()", "M", "2:5"],
        ["leer A[0]\nescribir A", "A", "1:6"]
    ]) {
        // Un solo aviso: usarlo después falla por lo mismo.
        assert.deepEqual(diagnose(source), [
            `${place} CLRS_ARRAY_NOT_INITIALIZED El arreglo «${name}» no existe todavía. ` +
                `Créalo antes de usar sus posiciones con «${name} = []».`
        ], source);
    }
});

test("en una función, escribir en una posición cambia el arreglo de fuera", async () => {
    const source = program(
        "A = [1, 2]", "Cambiar()", "    A[0] = 9", "Cambiar()", "escribir A",
        "memo = []", "Fib(n)", "    si n < 2", "        retornar n", "    si memo[n] == NULO", "        memo[n] = Fib(n - 1) + Fib(n - 2)",
        "    retornar memo[n]", "escribir Fib(80)");

    assert.deepEqual(diagnose(source), []);
    assert.deepEqual((await runProgram(source)).lines, ["[9, 2]", "23416728348467684"]);
});

test("el editor avisa de lo que falla siempre", () => {
    const cases = [
        ["x = 5\nx[0] = 1", "2:1 CLRS_INVALID_INDEXING «x» contiene un número"],
        ["x = 5\nsi x > 1\n    x = VERDAD\nescribir x[0]", "4:10 CLRS_INVALID_INDEXING «x» contiene un número o un valor lógico"],
        ["s = \"hola\"\ns[0] = \"H\"", "2:1 CLRS_INVALID_INDEXING «s» es una cadena y sus caracteres no se pueden cambiar"],
        ["x = NULO\nescribir x[0]", "2:10 CLRS_INVALID_INDEXING «x» vale NULO"],
        ["F()\n    retornar 5\nx = F()\nescribir x[0]", "4:10 CLRS_INVALID_INDEXING «x» contiene un número"],
        ["F()\n    retornar 1\nescribir F[0]", "3:10 CLRS_INVALID_INDEXING «F» es una función"],
        [`${STD}n = Longitud("a")\nescribir n[0]`, "3:10 CLRS_INVALID_INDEXING «n» contiene un número"],
        ["M = []\npara i = 0 hasta 2\n    para j = 0 hasta 2\n        M[i][j] = 0",
            "4:9 CLRS_INVALID_INDEXING «M[i]» vale NULO y no tiene posiciones. Crea antes el arreglo con «M[i] = []»."],
        ["M = [1, 2]\nM[0][0] = 5", "2:1 CLRS_INVALID_INDEXING «M[0]» contiene un número"],
        ["A = [1]\nescribir A[-1]", "2:12 CLRS_INVALID_INDEXING El índice de «A» debe ser un número entero mayor o igual que cero, y es -1."],
        ["A = [1]\nA[1.5] = 2", "2:3 CLRS_INVALID_INDEXING El índice de «A» debe ser un número entero mayor o igual que cero, y es 1.5."],
        ["A = [1]\nescribir A[\"0\"]", "2:12 CLRS_INVALID_INDEXING El índice de «A» debe ser un número entero, y es una cadena. Conviértela con «ANumero»."],
        ["A = [1]\nescribir A[A]", "2:12 CLRS_INVALID_INDEXING El índice de «A» debe ser un número entero, y es un arreglo."],
        ["F(A)\n    retornar A[VERDAD]\nescribir F([1])", "2:16 CLRS_INVALID_INDEXING El índice de «A» debe ser un número entero, y es un valor lógico."]
    ];

    for (const [source, expected] of cases) {
        const found = diagnose(source);

        assert.equal(found.length, 1, source);
        assert.ok(found[0].startsWith(expected), `${source}\n${found[0]}`);
    }
});

test("el editor no avisa si el programa puede ser correcto", () => {
    for (const source of [
        "x = 5\nx = []\nx[0] = 1", "x = 0\nleer x\nescribir x[0]", "s = \"hola\"\nescribir s[0]",
        "F(a)\n    a[0] = 1\n    retornar a[0]\nescribir F([1])", "A = [1]\nn = 3\nescribir A[n / 2]",
        "M = []\npara i = 0 hasta 2\n    M[i] = []\n    M[i][0] = 1", "Llenar(M)\n    M[0] = []\nM = []\nLlenar(M)\nM[0][0] = 1",
        "M = []\nN = M\nN[0] = [1]\nM[0][0] = 5", `${STD}M = []\nAgregar(M, [1])\nM[0][0] = 5`, "F()\n    retornar [[1]]\nM = F()\nM[0][0] = 5",
        // Quien incluya el archivo puede haberla cambiado antes de llamar.
        "datos = NULO\nF(i)\n    retornar datos[i]",
        // Un objeto de JavaScript se consulta por el nombre de sus propiedades.
        "escribir process[\"platform\"], globalThis[\"Number\"][\"name\"]"
    ]) {
        assert.deepEqual(diagnose(source), [], source);
    }
});

test("el programa, las pruebas y el depurador dan el mismo resultado y el mismo error", async () => {
    const setup = ["A = [1, [2, 3], \"hola\"]", "vacio = NULO", "n = 5", "s = \"abc\"", "i = 0 - 1", "medio = 1 / 2", "texto = \"1\""];
    const bindings = { A: [1, [2, 3], "hola"], vacio: null, n: 5, s: "abc", i: -1, medio: 0.5, texto: "1" };
    const evaluate = new Function(
        `${buildRuntimeValues("clrs")}\n${buildRuntimeDebugger("clrs")}\nreturn { evaluate: evaluateRuntimeDebugExpression_clrs, toText: toText_clrs };`)();
    const compiler = new BreakpointExpressionCompiler();
    const debug = text => {
        try { return evaluate.toText(evaluate.evaluate(compiler.compileBreakpoint({ condition: text }).value.condition, bindings)); } catch (error) { return error.message; }
    };
    const expressions = [
        "A[0]", "A[1]", "A[1][1]", "A[2][3]", "A[9]", "s[0]", "s[9]", "A[9] == NULO", "\"A = \" + A", "\"\" + VERDAD + NULO", "Copiar(A)",
        "A[i]", "A[medio]", "A[texto]", "A[vacio]", "A[0][0]", "A[9][0]", "vacio[0]", "n[0]", "s[i]", "Longitud(vacio)", "Longitud(n)"
    ];
    const failing = expressions.map(debug).map((text, index) => [expressions[index], text]);
    const { lines, error } = await runProgram(program(
        "incluir \"clrs.lib.std\"", "incluir \"clrs.lib.tst\"",
        // Como parámetros, el editor no sabe qué contienen.
        ...expressions.flatMap((text, index) => [`Caso${index}(A, vacio, n, s, i, medio, texto)`, `    valor = ${text}`, "    LanzarError(\"\" + valor)"]),
        ...setup, ...expressions.map((_, index) => `escribir AfirmarError(Caso${index}, [A, vacio, n, s, i, medio, texto])`)
    ));

    assert.equal(error, "");
    assert.deepEqual(lines.map((text, index) => [expressions[index], text]), failing);
    assert.equal(lines.filter(text => /índice|posiciones|necesita/u.test(text)).length, 11);
});

test("una escritura no válida detiene el programa en su línea y no cambia nada", async () => {
    const cases = await Promise.all([
        ["Poner(M, i, v)\n    M[i] = v\nA = [1, 2]\nPoner(A, 0 - 1, 9)", "El índice de «M» debe ser un número entero mayor o igual que cero, y es -1.", "Línea 2, columna 5"],
        ["Poner(x)\n    x[0] = 1\nn = 5\nPoner(n)", "«x» contiene un número y no tiene posiciones.", "Línea 2, columna 5"],
        ["Poner(s)\n    s[0] = \"H\"\nPoner(\"hola\")", "«s» es una cadena y sus caracteres no se pueden cambiar.", "Línea 2, columna 5"],
        ["Poner(M)\n    M[1][0] = 1\nPoner([[1]])", "«M[1]» vale NULO y no tiene posiciones.", "Línea 2, columna 5"],
        ["Poner(A)\n    leer A[0]\nPoner(NULO)", "«A» vale NULO y no tiene posiciones.", "Línea 2, columna 5"]
    ].map(async ([source, message, place]) => ({ ...await runProgram(source, { input: "7\n" }), message, place })));

    for (const { status, error, message, place } of cases) {
        assert.equal(status, 70);
        assert.ok(error.includes(message), error);
        assert.ok(error.endsWith(place), error);
    }
});
