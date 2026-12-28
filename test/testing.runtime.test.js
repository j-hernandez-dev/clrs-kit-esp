import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { buildProgramRuntime } from "../src/compiler/runtime/ProgramRuntimeSource.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { getGuiRuntimeFactorySource } from "../src/runtime/gui/GuiRuntimeSource.js";
import { VALUE_RULES } from "../src/language/ValueRules.js";
import { createTestingRuntime } from "../src/runtime/testing/TestingRuntime.js";
import { createTestingValues } from "../src/runtime/testing/TestingValues.js";
import { TestingFunctionName } from "../src/standard-library/LibraryNames.js";
import { canInvokeStandardSynchronously } from "../src/standard-library/StandardLibraryInvocation.js";

/**
 * Las once funciones de `clrs.lib.tst` al ejecutarse. Los mensajes se prueban
 * sobre el runtime; los programas comprueban la entrada, la salida, los
 * errores y las ubicaciones reales.
 */

const MAIN = "/p/main.clrs";
const TST = "incluir \"clrs.lib.tst\"\n";
const STD = "incluir \"clrs.lib.std\"\n";
const GUI = "incluir \"clrs.lib.gui\"\n";
const AT = Object.freeze({ startLine: 7, startColumn: 5, endLine: 7, endColumn: 20 });

const createRuntime = (options = {}) => createTestingRuntime({
    names: TestingFunctionName,
    values: createTestingValues(VALUE_RULES),
    describeError: error => error.message,
    ...options
});

/** El mensaje con el que falla una función, por líneas, o null si no falla. */
function failureOf(method, ...args) {
    try {
        createRuntime()[method](AT, args);
        return null;
    } catch (error) {
        assert.equal(error.name, "CLRSUserError");
        assert.equal(error.location, AT);
        return error.message.split("\n");
    }
}

function createArtifact(source, { files = {}, runtimeContext } = {}) {
    const service = new CompilationService({ sourceResolver: new MemorySourceResolver(files) });
    const { ast, semanticModel, sources } = service.prepareSource(source, MAIN);

    return service.createArtifact(ast, MAIN, { semanticModel, sources, runtimeContext });
}

/** Ejecuta el JavaScript generado con la entrada libre, como en la terminal. */
async function run(source, options = {}) {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-tst-"));

    try {
        const file = path.join(directory, "main.mjs");
        writeFileSync(file, createArtifact(source, options).generatedCode);

        const child = spawn(process.execPath, [file], {
            env: { ...process.env, ...options.env }, timeout: 60000, windowsHide: true
        });
        const read = stream => {
            let text = "";
            stream.setEncoding("utf8").on("data", chunk => { text += chunk; });
            return () => text.replaceAll("\r\n", "\n").trim();
        };
        const [stdout, stderr] = [read(child.stdout), read(child.stderr)];
        // Un programa que no lee puede terminar antes de recibir la entrada.
        child.stdin.on("error", () => {});
        child.stdin.end(options.input ?? "");

        const status = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));

        return { status, stdout: stdout(), stderr: stderr() };
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

// Comparación --------------------------------------------------------------------------

test("AfirmarIgual compara el contenido de los arreglos", () => {
    for (const [expected, actual] of [
        [1, 1], ["a", "a"], [null, null], [true, true], [[], []], [NaN, NaN], [0, -0],
        // Una posición sin valor es NULO.
        [null, undefined], [[null, 1], Object.assign([], { 1: 1 })],
        [[1, [2, ["x", null]]], [1, [2, ["x", null]]]]
    ]) {
        assert.equal(failureOf("assertEqual", expected, actual), null, JSON.stringify(expected));
        assert.notEqual(failureOf("assertNotEqual", expected, actual), null, JSON.stringify(expected));
    }
    for (const [expected, actual] of [[1, 2], [1, "1"], [null, false], [0, null], [[1], [2]], [[1], [1, 2]], [[], null], [undefined, 0]]) {
        assert.notEqual(failureOf("assertEqual", expected, actual), null, JSON.stringify([expected, actual]));
        assert.equal(failureOf("assertNotEqual", expected, actual), null, JSON.stringify([expected, actual]));
    }
});

test("el mensaje muestra los valores como se escriben en CLRS y explica la diferencia", () => {
    const cases = [
        [7, 6, ["Se esperaba  7", "Se obtuvo    6"]],
        [true, null, [
            "Se esperaba  VERDAD", "Se obtuvo    NULO", "Una posición sin valor da NULO, y una función que no retorna nada también."
        ]],
        [null, 0, ["Se esperaba  NULO", "Se obtuvo    0"]],
        [[1, 2, 3], [1, 3, 2], [
            "Se esperaba  [1, 2, 3]", "Se obtuvo    [1, 3, 2]", "Primera diferencia: posición 1, se esperaba 2 y se obtuvo 3."
        ]],
        [[[1, 2], [3, 4]], [[1, 2], [3, 5]], [
            "Se esperaba  [[1, 2], [3, 4]]", "Se obtuvo    [[1, 2], [3, 5]]",
            "Primera diferencia: posición [1][1], se esperaba 4 y se obtuvo 5."
        ]],
        [[1, 2, 3], [1], ["Se esperaba  [1, 2, 3]", "Se obtuvo    [1]", "El arreglo esperado tiene 3 elementos y el obtenido, 1."]],
        [[[1]], [[1, 2]], [
            "Se esperaba  [[1]]", "Se obtuvo    [[1, 2]]", "En la posición 0, el arreglo esperado tiene 1 elemento y el obtenido, 2."
        ]],
        [5, "5", [
            "Se esperaba  5", "Se obtuvo    \"5\"", "Son de tipos distintos: se esperaba un número y se obtuvo una cadena."
        ]],
        [0.3, 0.1 + 0.2, [
            "Se esperaba  0.3", "Se obtuvo    0.30000000000000004",
            "Sólo cambian los últimos decimales, que las operaciones no conservan exactos: usa AfirmarAproximado."
        ]],
        // Un infinito no es un decimal que se perdió.
        [0, Infinity, ["Se esperaba  0", "Se obtuvo    Infinity"]],
        [0, NaN, ["Se esperaba  0", "Se obtuvo    NaN"]],
        // Una barra inversa se escribe sola: en CLRS, dos son dos.
        ["a\t\"b\"\n", "C:\\datos", ["Se esperaba  \"a\\t\\\"b\\\"\\n\"", "Se obtuvo    \"C:\\datos\""]]
    ];

    for (const [expected, actual, lines] of cases) {
        assert.deepEqual(failureOf("assertEqual", expected, actual), lines);
    }
});

test("entre dos cadenas parecidas, el mensaje dice qué cambia", () => {
    const hint = (expected, actual) => failureOf("assertEqual", expected, actual)[2] ?? null;

    assert.equal(hint("Hola", "hola"), "Sólo cambian las mayúsculas y las minúsculas.");
    assert.equal(hint("Hola, Ana", "Hola,  Ana "), "Sólo cambian los espacios.");
    assert.equal(hint("canción", "cancion"), "Sólo cambian los acentos.");
    assert.equal(hint("sol", "sal"), null);
    assert.equal(hint("Buenos días a todos", "Buenos días a ustedes"), "Las cadenas son iguales hasta la posición 13.");
    assert.equal(hint("Buenos días a todos", "Malos días a todos"), null);
});

test("los valores largos, anidados o que se contienen se recortan", () => {
    const { describe } = createTestingValues(VALUE_RULES);
    const numbers = Array.from({ length: 1000 }, (_, index) => index);
    const cyclic = [1];
    cyclic.push(cyclic);

    assert.match(describe(numbers), /^\[0, 1, 2, .*, 29, … 970 más\]$/u);
    assert.match(describe("x".repeat(500)), /^"x{200}"… \(500 caracteres\)$/u);
    assert.equal(describe(cyclic), "[1, […]]");
    assert.equal(describe(Array.from({ length: 20 }).reduce(inner => [inner], 0)), "[[[[[[[[[…]]]]]]]]]");

    const changed = [...numbers];
    changed[700] = 0;
    assert.equal(failureOf("assertEqual", numbers, changed)[2], "Primera diferencia: posición 700, se esperaba 700 y se obtuvo 0.");
});

test("la comparación admite listas enlazadas largas y arreglos que se contienen", () => {
    const list = last => {
        let result = last;
        for (let index = 0; index < 100000; index += 1) { result = [index, result]; }
        return result;
    };
    const cyclic = () => {
        const array = [1];
        array.push(array);
        return array;
    };

    assert.equal(failureOf("assertEqual", list(null), list(null)), null);
    assert.notEqual(failureOf("assertEqual", list(null), list(0)), null);
    assert.equal(failureOf("assertEqual", cyclic(), cyclic()), null);
});

// Las demás afirmaciones -----------------------------------------------------------------

test("AfirmarVerdadero y AfirmarFalso sólo admiten valores lógicos", () => {
    assert.equal(failureOf("assertTrue", true), null);
    assert.equal(failureOf("assertFalse", false), null);
    assert.deepEqual(failureOf("assertTrue", false), ["Se esperaba  VERDAD", "Se obtuvo    FALSO"]);
    assert.deepEqual(failureOf("assertTrue", 1), [
        "Se esperaba  VERDAD", "Se obtuvo    1", "La condición debe ser un valor lógico, y es un número."
    ]);
    assert.deepEqual(failureOf("assertFalse", null), ["Se esperaba  FALSO", "Se obtuvo    NULO"]);
});

test("AfirmarAproximado admite la tolerancia exacta y explica el resto", () => {
    for (const args of [[0.3, 0.1 + 0.2, 0], [1, 1.1, 0.1], [10, 9, 1], [Infinity, Infinity, 0], [100, 100.4, 0.5]]) {
        assert.equal(failureOf("assertClose", ...args), null, String(args));
    }
    assert.deepEqual(failureOf("assertClose", 1, 1.5, 0.1), [
        "Se esperaba  1, con una tolerancia de 0.1", "Se obtuvo    1.5", "La diferencia es 0.5."
    ]);
    assert.equal(failureOf("assertClose", 1, "1", 0.1)[2], "Se esperaba un número y se obtuvo una cadena.");
    for (const actual of [NaN, Infinity]) {
        assert.equal(failureOf("assertClose", 1, actual, 0.1).length, 2);
    }
    // Lo que escribe quien prueba está mal: no es un fallo del código probado.
    assert.match(failureOf("assertClose", [1], [1], 0.1)[0], /«esperado» debe ser un número, y es un arreglo\. Compara los elementos uno por uno/u);
    assert.match(failureOf("assertClose", 1, 1)[0], /«tolerancia» debe ser un número, y es NULO/u);
    assert.match(failureOf("assertClose", 1, 1, -1)[0], /no puede ser negativa, y es -1/u);
});

test("AfirmarContiene busca en arreglos y en cadenas", () => {
    for (const args of [[2, [1, 2]], [[2], [[1], [2]]], ["ol", "hola"], [null, [null]], ["", "a"]]) {
        assert.equal(failureOf("assertContains", ...args), null, JSON.stringify(args));
    }
    assert.deepEqual(failureOf("assertContains", 3, [1, 2]), ["Se buscaba  3", "En          [1, 2]"]);
    assert.equal(failureOf("assertContains", "Listo", ["a", "Listo: 3"])[2],
        "La posición 1 contiene ese texto, pero no es igual: es \"Listo: 3\".");
    assert.equal(failureOf("assertContains", 1, "a1")[2], "En una cadena se busca otra cadena, y se buscaba un número.");
    assert.equal(failureOf("assertContains", 1, null)[2], "Sólo se puede buscar en un arreglo o en una cadena.");
});

test("AfirmarError devuelve el mensaje y falla si no hay error", async () => {
    let recovered = 0;
    const cancelled = new Error("detener");
    const runtime = createRuntime({ isCancellation: error => error === cancelled, recover: () => { recovered += 1; } });
    const fail = error => () => { throw error; };

    assert.equal(await runtime.assertError(AT, [(a, b) => { throw new Error(`no se puede ${a + b}`); }, [1, 2]]), "no se puede 3");
    assert.equal(await runtime.assertError(AT, [async () => { throw new Error("después"); }, []]), "después");
    assert.equal(recovered, 2);

    function $clrs$0$f$52657469726172() { return 50; }
    await assert.rejects(runtime.assertError(AT, [$clrs$0$f$52657469726172, []]), error => {
        assert.deepEqual(error.clrsTest, { status: "failed", heading: "Falló AfirmarError" });
        assert.equal(error.message, "Se esperaba un error al llamar a «Retirar», y terminó sin ninguno.\nDevolvió 50.");
        return true;
    });
    await assert.rejects(runtime.assertError(AT, [5, []]), /es el nombre de una función, sin paréntesis: .*Se recibió un número/u);
    await assert.rejects(runtime.assertError(AT, [fail(cancelled)]), /o \[\] si no recibe ninguno/u);

    // Estos no son el error que se espera, sino el final de la prueba.
    for (const method of ["failTest", "skipTest"]) {
        await assert.rejects(runtime.assertError(AT, [() => runtime[method](AT, ["fin"]), []]),
            error => error.clrsTest.status === (method === "failTest" ? "failed" : "skipped"));
    }
    await assert.rejects(runtime.assertError(AT, [fail(cancelled), []]), error => error === cancelled);
    assert.equal(recovered, 2);
});

test("FallarPrueba y OmitirPrueba terminan la prueba con su motivo", () => {
    const thrown = (method, reason) => {
        try { createRuntime()[method](AT, [reason]); } catch (error) { return [error.clrsTest.status, error.message]; }
    };

    assert.deepEqual(thrown("failTest", "no debía llegar"), ["failed", "no debía llegar"]);
    assert.deepEqual(thrown("failTest"), ["failed", "Se llamó a FallarPrueba sin un mensaje."]);
    assert.deepEqual(thrown("skipTest", " falta decidir "), ["skipped", "falta decidir"]);
    assert.deepEqual(thrown("skipTest", 3), ["skipped", "3"]);
});

test("la entrada preparada se lee en orden, y la siguiente la sustituye", () => {
    const runtime = createRuntime();

    assert.equal(runtime.readInput(), null, "sin preparar nada, se lee como siempre");
    runtime.setInput(AT, [["Ana", 30, true]]);
    assert.deepEqual([runtime.readInput(), runtime.readInput()], ["Ana", "30"]);
    runtime.setInput(AT, [["otra"]]);
    assert.equal(runtime.readInput(), "otra");
    assert.throws(() => runtime.readInput(), /pidió otro dato con «leer», pero PrepararEntrada sólo preparó 1\./u);
    runtime.setInput(AT, [[]]);
    assert.throws(() => runtime.readInput(), /no preparó ninguno/u);
    assert.throws(() => runtime.setInput(AT, ["Ana"]), /recibe un arreglo .* Se recibió una cadena\./u);
    assert.throws(() => runtime.setInput(AT, [["a", null]]), /La posición 1 de PrepararEntrada .* y es NULO\./u);
});

test("la salida se obtiene por líneas, y quien la recibe no puede cambiarla", () => {
    const runtime = createRuntime();

    runtime.recordOutput("uno\ndos");
    runtime.recordOutput("");
    runtime.getOutput().push("ajena");
    assert.deepEqual(runtime.getOutput(), ["uno", "dos", ""]);
});

// Programas --------------------------------------------------------------------------------

test("un programa sin la biblioteca de pruebas genera el JavaScript de siempre", () => {
    const { dependencies, library, endProgram } = buildProgramRuntime(undefined);

    assert.doesNotMatch(dependencies + library + endProgram, /testing|clrsTest/iu);
    // Incluirla sin usarla tampoco agrega nada; la línea en blanco mantiene las ubicaciones.
    assert.equal(createArtifact(`${TST}escribir 1`).generatedCode, createArtifact("\nescribir 1").generatedCode);

    const { generatedCode } = createArtifact(`${TST}AfirmarIgual(1, 1)`);
    assert.match(generatedCode, /^function AfirmarIgual\(/mu);
    assert.doesNotMatch(generatedCode, /^function (?:AfirmarFalso|ObtenerSalida)\(|node:util/mu);
});

test("una afirmación que no se cumple señala su línea, no la de la función que prueba", async () => {
    const files = { "/p/doble.clrs": "Doble(n)\n    m = n * 2\n    retornar m\n" };
    const program = `${TST}incluir "./doble.clrs"\n\nPrincipal()\n    AfirmarIgual(4, Doble(2))\n    AfirmarIgual([7], [Doble(3)])\n    escribir "no llega"\n`;
    const { status, stdout, stderr } = await run(program, { files });

    assert.deepEqual([status, stdout], [70, ""]);
    assert.equal(stderr, [
        "✕ Falló AfirmarIgual", "",
        "  Se esperaba  [7]", "  Se obtuvo    [6]", "  Primera diferencia: posición 0, se esperaba 7 y se obtuvo 6.",
        "  Línea 6, columna 5"
    ].join("\n"));

    // En un archivo incluido, también dice cuál es.
    const included = await run("incluir \"./revisar.clrs\"\nRevisar(3)", {
        files: { "/p/revisar.clrs": `${TST}\nRevisar(n)\n    AfirmarVerdadero(n > 5)\n` }
    });
    assert.match(included.stderr, /Archivo revisar\.clrs, línea 4, columna 5$/u);
});

test("se prueba un programa completo con su entrada y su salida", async () => {
    const files = {
        "/p/saludo.clrs": "Saludar()\n    nombre = \"\"\n    edad = 0\n    leer nombre, edad\n" +
            "    escribir \"Hola,\", nombre\n    escribir edad + 1, VERDAD, [1, 2]\n"
    };
    const { status, stdout, stderr } = await run([
        `${TST}incluir "./saludo.clrs"`, "", "Principal()",
        "    PrepararEntrada([\"Ana\", 30])", "    Saludar()",
        "    AfirmarIgual([\"Hola, Ana\", \"31 VERDAD [1, 2]\"], ObtenerSalida())",
        "    AfirmarIgual(2, 2)", "    escribir \"listo\""
    ].join("\n"), { files });

    assert.deepEqual([status, stderr], [0, ""]);
    assert.deepEqual(stdout.split("\n"), ["Hola, Ana", "31 VERDAD [1, 2]", "listo"]);

    const missing = await run(`${TST}incluir "./saludo.clrs"\nPrepararEntrada(["Ana"])\nSaludar()`, { files });
    assert.equal(missing.status, 70);
    assert.match(missing.stderr, /^✕ Error de ejecución\n\n {2}El programa pidió otro dato .*\n {2}Archivo saludo\.clrs, línea 4/u);
});

test("AfirmarError recibe los errores de CLRS con su mensaje en español", async () => {
    const { status, stdout, stderr } = await run([
        `${TST}${STD}Medir(valor)`, "    retornar Longitud(valor)",
        "Retirar(saldo, monto)", "    si monto > saldo", "        LanzarError(\"Saldo insuficiente\")", "    retornar saldo - monto",
        "Principal()", "    escribir AfirmarError(Retirar, [100, 500])", "    escribir AfirmarError(Medir, [NULO])",
        "    escribir AfirmarError(LanzarError, [\"propio\"])", "    AfirmarError(Retirar, [500, 100])"
    ].join("\n"));

    assert.deepEqual(stdout.split("\n"), [
        "Saldo insuficiente", "«Longitud» necesita una cadena o un arreglo, y recibió NULO.", "propio"
    ]);
    assert.equal(status, 70);
    assert.match(stderr, /^✕ Falló AfirmarError\n\n {2}.*«Retirar».*\n {2}Devolvió 400\.\n {2}Línea 13, columna 5$/u);
});

test("omitir termina el programa sin error, y fallar lo dice en el encabezado", async () => {
    const [skipped, failed] = await Promise.all([
        run(`${TST}escribir "antes"\nOmitirPrueba("falta decidir")\nescribir "después"`),
        run(`${TST}FallarPrueba("no debía llegar")`)
    ]);

    assert.deepEqual(skipped, { status: 0, stdout: "antes", stderr: "○ Prueba omitida: falta decidir" });
    assert.deepEqual(failed, { status: 70, stdout: "", stderr: "✕ La prueba falló\n\n  no debía llegar\n  Línea 2, columna 1" });
});

test("comparar o mostrar un arreglo de CLRS no lo modifica", async () => {
    const { stdout, stderr } = await run(
        `${TST}A = []\nA[2] = 5\nAfirmarIgual([NULO, NULO, 5], A)\nAfirmarContiene(NULO, A)\nescribir A, A[9]\n` +
        "M = [1]\nescribir M, M[1]\nf = AfirmarIgual\nf([1], A)");

    assert.equal(stdout, "[NULO, NULO, 5] NULO\n[1] NULO");
    assert.match(stderr, /Se obtuvo {4}\[NULO, NULO, 5\]/u);
    // Desde una variable no se conoce la llamada: vale la última línea.
    assert.match(stderr, /Línea 10, columna 1$/u);
});

test("en un programa gráfico, una respuesta inmediata puede afirmar", async () => {
    const callback = body => createArtifact([
        `${TST}${GUI}AlCerrar(id)`, `    ${body}`, "    retornar VERDAD",
        "Principal()", "    Ventana(\"v\", \"\")", "    Conectar(\"v\", \"cerrar\", AlCerrar)"
    ].join("\n"), { runtimeContext }).generatedCode;
    assert.equal(canInvokeStandardSynchronously("AfirmarIgual"), true);
    assert.equal(canInvokeStandardSynchronously("AfirmarError"), false);

    const runtimeContext = { gui: {
        moduleUrl: new URL("./fixtures/gui/binding-testing-stub.mjs", import.meta.url).href,
        factorySource: getGuiRuntimeFactorySource()
    } };

    assert.match(callback("AfirmarVerdadero(VERDAD)"), /\$clrs\$gui\$callback\([^,]+, true,/u);
    // AfirmarError espera a otra función, y una respuesta inmediata no puede.
    assert.throws(() => callback("AfirmarError(AlCerrar, [id])"), error => /inmediat/u.test(JSON.stringify(error.diagnostics)));

    const { status, stdout, stderr } = await run(
        `${TST}${GUI}F()\n    AfirmarFalso(VERDAD)\nPrincipal()\n    escribir "abre"\n    AfirmarIgual(["abre"], ObtenerSalida())\n    F()`,
        { runtimeContext });

    assert.deepEqual([status, stdout], [70, "abre"]);
    assert.match(stderr, /^✕ Falló AfirmarFalso\n[^]*Línea 4, columna 5$/u);
});
