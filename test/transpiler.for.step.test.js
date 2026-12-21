import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";

/**
 * Las cuatro formas del ciclo para (CLRS: to, downto, by) en JavaScript.
 * Los límites son inclusivos: b sólo se visita si el paso lo alcanza.
 */

function generate(lines) {
    return new JavaScriptGenerator().generate(parseSource(lines.join("\n")).ast);
}

/** Código del usuario sin instrumentación y con los nombres públicos. */
function readable(lines) {
    return generate(lines).userCode
        .split("\n")
        .filter(line => !/^\s*(setRuntimeLocation|recordRuntimeCoverage|registerRuntimeGlobals|enterRuntimeFrame|enterRuntimeBlock|leaveRuntimeBlock)/u.test(line))
        .map(line => line
            .replace(/\$clrs\$[0-9a-z]+\$[a-z]\$([0-9a-f]+)/gu, (_, hex) =>
                hex.match(/../gu).map(code => String.fromCodePoint(parseInt(code, 16))).join(""))
            .replace(/\(setRuntimeLocation_[^,]+(?:, [^,)]+){3}\), /gu, "(")
            .replace(/_[0-9a-z]+\(/gu, "(")
            .trim())
        .filter(Boolean)
        .join("\n");
}

/** Incremento del primer ciclo para, sin la instrumentación de ubicación. */
function incrementOf(lines) {
    const header = readable(lines).split("\n").find(line => line.startsWith("for ("));
    const increment = header.slice(header.lastIndexOf("; ") + 2, header.lastIndexOf(")"));

    return increment.replace(/^(\w+) = \((.*)\)$/u, "$1 = $2");
}

function run(lines) {
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        input: generate(lines).generatedCode,
        encoding: "utf8",
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        timeout: 60000,
        windowsHide: true
    });

    return {
        status: execution.status,
        stdout: execution.stdout.trim().split(/\r?\n/u).filter(Boolean),
        stderr: execution.stderr
    };
}

function visits(header) {
    return run([header, "    escribir i"]).stdout;
}

test("sin paso se conserva el 1 implícito", () => {
    assert.equal(incrementOf(["para i = 1 hasta 3", "    escribir i"]), "i = i + 1");
    assert.equal(incrementOf(["para i = 3 bajahasta 1", "    escribir i"]), "i = i - 1");
});

test("un paso literal positivo se emite sin comprobación", () => {
    assert.equal(incrementOf(["para i = 1 hasta 9 paso 3", "    escribir i"]), "i = i + 3");
    assert.equal(incrementOf(["para i = 9 bajahasta 1 paso 0.5", "    escribir i"]), "i = i - 0.5");
    assert.equal(incrementOf(["para i = 9 bajahasta 1 paso (2)", "    escribir i"]), "i = i - (2)");
    assert.equal(incrementOf(["para i = 1 hasta 9 paso +2", "    escribir i"]), "i = i + (+2)");
});

test("un paso calculado pasa por la comprobación en ejecución", () => {
    assert.equal(
        incrementOf(["k = 2", "para i = 1 hasta 9 paso k", "    escribir i"]),
        "i = i + checkForStep(k)"
    );
    assert.equal(
        incrementOf(["a = 5", "b = 3", "para i = 9 bajahasta 1 paso a - b", "    escribir i"]),
        "i = i - checkForStep(a - b)"
    );
});

test("las cuatro formas visitan los valores de CLRS con límites inclusivos", () => {
    assert.deepEqual(visits("para i = 1 hasta 5"), ["1", "2", "3", "4", "5"]);
    assert.deepEqual(visits("para i = 5 bajahasta 1"), ["5", "4", "3", "2", "1"]);
    assert.deepEqual(visits("para i = 1 hasta 10 paso 3"), ["1", "4", "7", "10"]);
    assert.deepEqual(visits("para i = 10 bajahasta 1 paso 3"), ["10", "7", "4", "1"]);
});

test("si el paso no alcanza el límite, el límite no se visita", () => {
    assert.deepEqual(visits("para i = 1 hasta 10 paso 4"), ["1", "5", "9"]);
    assert.deepEqual(visits("para i = 10 bajahasta 1 paso 4"), ["10", "6", "2"]);
});

test("un rango vacío no ejecuta el cuerpo con ningún paso", () => {
    assert.deepEqual(visits("para i = 5 hasta 1 paso 2"), []);
    assert.deepEqual(visits("para i = 1 bajahasta 5 paso 2"), []);
});

test("el paso admite decimales", () => {
    assert.deepEqual(visits("para i = 0 hasta 2 paso 0.5"), ["0", "0.5", "1", "1.5", "2"]);
});

test("un paso compuesto se resta completo y no por partes", () => {
    assert.deepEqual(run([
        "a = 5",
        "b = 3",
        "para i = 10 bajahasta 0 paso a - b",
        "    escribir i"
    ]).stdout, ["10", "8", "6", "4", "2", "0"]);
});

test("el paso se evalúa en cada vuelta", () => {
    assert.deepEqual(run([
        "k = 1",
        "para i = 1 hasta 20 paso k",
        "    escribir i",
        "    k = k * 2"
    ]).stdout, ["1", "3", "7", "15"]);
});

test("el paso puede usar la variable del ciclo", () => {
    assert.deepEqual(visits("para i = 1 hasta 40 paso i"), ["1", "2", "4", "8", "16", "32"]);
});

test("el paso puede ser una llamada a función", () => {
    assert.deepEqual(run([
        "Salto(n)",
        "    retornar n * 2",
        "Principal()",
        "    para i = 0 hasta 12 paso Salto(2)",
        "        escribir i"
    ]).stdout, ["0", "4", "8", "12"]);
});

test("los ciclos con paso respetan el ámbito de bloque de su variable", () => {
    assert.deepEqual(run([
        "i = 100",
        "para j = 0 hasta 4 paso 2",
        "    escribir j",
        "para j = 9 bajahasta 0 paso 3",
        "    escribir j",
        "para i = 0 hasta 6 paso 3",
        "    escribir i",
        "escribir i"
    ]).stdout, ["0", "2", "4", "9", "6", "3", "0", "0", "3", "6", "9"]);
});

test("un paso calculado no positivo detiene el programa con un error en español", () => {
    const cases = [
        ["k = 0", "valió 0"],
        ["k = 0 - 2", "valió -2"],
        ["k = \"a\"", "fue una cadena"],
        ["k = VERDAD", "fue un valor lógico"],
        ["k = NULO", "fue nulo"]
    ];

    for (const [assignment, description] of cases) {
        const execution = run([assignment, "para i = 1 hasta 3 paso k", "    escribir i"]);

        assert.equal(execution.status, 70, assignment);
        assert.deepEqual(execution.stdout, ["1"], assignment);
        assert.match(
            execution.stderr,
            new RegExp(`El paso del ciclo «para» debe ser un número mayor que cero; en esta vuelta ${description}\\.`, "u"),
            assignment
        );
        assert.match(execution.stderr, /Línea 2, columna 25/u, assignment);
    }
});

test("un paso que se vuelve inválido a mitad del ciclo se detecta en esa vuelta", () => {
    const execution = run([
        "k = 2",
        "para i = 10 bajahasta 0 paso k",
        "    escribir i",
        "    si i < 7",
        "        k = 0"
    ]);

    assert.equal(execution.status, 70);
    assert.deepEqual(execution.stdout, ["10", "8", "6"]);
    assert.match(execution.stderr, /en esta vuelta valió 0\./u);
    assert.match(execution.stderr, /Línea 2, columna 30/u);
});
