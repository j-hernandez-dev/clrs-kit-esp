import test from "node:test";
import assert from "node:assert/strict";
import {
    EventEmitter
} from "node:events";
import {
    spawn
} from "node:child_process";
import {
    mkdtemp,
    rm,
    writeFile
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
    fileURLToPath
} from "node:url";

import {
    ConsolePresenter
} from "../src/application/presenters/ConsolePresenter.js";
import {
    NodeProgramRunner
} from "../src/compiler/adapters/NodeProgramRunner.js";
import {
    TranspilerError
} from "../src/errors/TranspilerError.js";
import {
    formatDeveloperError,
    formatLanguageError,
    formatTerminalError
} from "../src/errors/ErrorFormatter.js";
import {
    LanguageDiagnosticsService
} from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import {
    tryParseSource
} from "../src/language/LanguageFrontend.js";
import {
    complexityReferenceCatalog
} from "./fixtures/complexity-reference-catalog.js";

const projectRoot = path.resolve(
    fileURLToPath(
        new URL("..", import.meta.url)
    )
);

/** Mensaje y posición («línea:columna») del error de sintaxis. */
function syntaxError(...lines) {
    return firstError("CLRS_PARSER_ERROR", lines);
}

function lexicalError(...lines) {
    return firstError("CLRS_LEXICAL_ERROR", lines);
}

function firstError(code, lines) {
    const [error] = tryParseSource(lines.join("\n")).errors;
    const [{ message, location }] = error.diagnostics;

    assert.equal(error.code, code);

    return [message, `${location.startLine}:${location.startColumn}`];
}

test("un paréntesis o corchete sin cerrar se nombra y señala su apertura", () => {
    const parenthesis = "Falta cerrar el paréntesis «(».";
    const bracket = "Falta cerrar el corchete «[».";

    assert.deepEqual(syntaxError("Principal()", "    x = (1"), [parenthesis, "2:9"]);
    assert.deepEqual(syntaxError("Principal(", "    escribir 1"), [parenthesis, "1:10"]);
    assert.deepEqual(syntaxError("F(x", "    retornar x"), [parenthesis, "1:2"]);
    assert.deepEqual(syntaxError("x = ((1)"), [parenthesis, "1:5"]);
    assert.deepEqual(syntaxError("x = f(1", "", "escribir (3)"), [parenthesis, "1:6"]);
    assert.deepEqual(syntaxError("A[1 = 3"), [bracket, "1:2"]);
    assert.deepEqual(syntaxError("x = [1, 2"), [bracket, "1:5"]);
});

test("un cierre que no corresponde o un operando de más no se toman por falta de cierre", () => {
    assert.deepEqual(syntaxError("x = [1, 2)"), ["Se esperaba «]», pero se encontró «)».", "1:10"]);
    assert.deepEqual(syntaxError("x = (1]"), [
        "Después de «1» se esperaba un operador o «)», pero se encontró «]».", "1:7"
    ]);
    assert.deepEqual(syntaxError("x = (1 2)"), [
        "Después de «1» se esperaba un operador o «)», pero se encontró «2».", "1:8"
    ]);
});

test("lo que se esperaba se resume y se señala el símbolo que falla", () => {
    assert.deepEqual(syntaxError("x = 1 + / 2"), [
        "Después de «+» se esperaba una expresión, pero se encontró «/».", "1:9"
    ]);
    assert.deepEqual(syntaxError("x 5"), [
        "Después de «x» se esperaba «(», «[» o «=», pero se encontró «5».", "1:3"
    ]);
    assert.deepEqual(syntaxError("x ="), [
        "Después de «=» se esperaba una expresión, pero se encontró el final de la línea.", "1:3"
    ]);
    assert.deepEqual(syntaxError("leer 5"), [
        "Después de «leer» se esperaba un identificador, pero se encontró «5».", "1:6"
    ]);
});

test("la sangría se explica sin nombres internos del compilador", () => {
    const deeper = "La línea tiene más sangría de la esperada: la anterior no abre un bloque.";

    assert.deepEqual(syntaxError("F()", "    retornar 1 +", ""), [
        "Después de «+» se esperaba una expresión, pero se encontró el final de la línea.", "2:16"
    ]);
    assert.deepEqual(syntaxError("si x > 1", "escribir 2"), [
        "Se esperaba un bloque con sangría, pero se encontró «escribir».", "2:1"
    ]);
    assert.deepEqual(syntaxError("F()", "    x = 1", "        z = 2"), [deeper, "3:9"]);
    assert.deepEqual(syntaxError("F(x, 1)", "    retornar x"), [deeper, "2:5"]);
});

test("cada instrucción va en su línea, y una expresión sólo sigue en otra entre paréntesis", () => {
    const continues = symbol => `Una línea no puede empezar con «${symbol}». ` +
        "Si continúa la expresión anterior, enciérrala toda entre paréntesis.";
    const second = symbol => `Cada instrucción va en su propia línea, y «${symbol}» empieza otra.`;

    assert.deepEqual(syntaxError("a = 1 b = 2"), [second("b"), "1:7"]);
    assert.deepEqual(syntaxError("escribir 1 escribir 2"), [second("escribir"), "1:12"]);
    assert.deepEqual(syntaxError("si x > 1 escribir x"), [second("escribir"), "1:10"]);
    assert.deepEqual(syntaxError("x = 5", "- 3"), [continues("-"), "2:1"]);
    assert.deepEqual(syntaxError("escribir 1", ", 2"), [continues(","), "2:1"]);
    // Se señala lo último que se escribió, no la línea siguiente.
    assert.deepEqual(syntaxError("F()", "    retornar", "F()"), [
        "Después de «retornar» se esperaba una expresión, pero se encontró el final de la línea.", "2:5"
    ]);
    assert.deepEqual(syntaxError("mientras", "    escribir 1"), [
        "Después de «mientras» se esperaba una expresión, pero se encontró el final de la línea.", "1:1"
    ]);

    for (const lines of [
        ["x = (1 +", "  2)"], ["x = [1,", "2,", "      3]"], ["F(a,", " b)", "    retornar a", "x = F(1,", "2)"],
        ["x = 1 // nota", "", "/* otra */", "x = 2"]
    ]) {
        assert.equal(tryParseSource(lines.join("\n")).ok, true, lines.join("\n"));
    }
});

test("una palabra reservada usada como nombre se dice con claridad", () => {
    const reserved = name => `«${name}» es una palabra reservada de CLRS y no puede usarse como nombre.`;

    assert.deepEqual(syntaxError("x = 1", "y = 2"), [reserved("y"), "2:1"]);
    assert.deepEqual(syntaxError("Punto(x, y)", "    retornar x"), [reserved("y"), "1:10"]);
    assert.deepEqual(syntaxError("para o = 1 hasta 3", "    escribir 1"), [reserved("o"), "1:6"]);
    assert.deepEqual(syntaxError("escribir y"), [reserved("y"), "1:10"]);
    assert.deepEqual(syntaxError("leer = 1"), [reserved("leer"), "1:1"]);
    assert.deepEqual(syntaxError("si = 1"), [reserved("si"), "1:1"]);
    assert.deepEqual(syntaxError("paso[0] = 1"), [reserved("paso"), "1:1"]);
    assert.deepEqual(syntaxError("VERDAD = 1"), [reserved("VERDAD"), "1:1"]);
});

test("los errores que vienen de otro lenguaje o de las matemáticas dicen cómo se escribe en CLRS", () => {
    const compare = "«=» asigna un valor a una variable. Para comparar se usa «==».";
    const chained = "Las comparaciones no se encadenan. Únelas con «y», por ejemplo: a < b y b < c.";

    assert.deepEqual(syntaxError("si x = 3", "    escribir 1"), [compare, "1:6"]);
    assert.deepEqual(syntaxError("mientras (x = 3)", "    escribir 1"), [compare, "1:13"]);
    assert.deepEqual(syntaxError("a = b = 3"), ["Se encontró contenido adicional no esperado: «=».", "1:7"]);
    assert.deepEqual(syntaxError("si 0 < x < 9", "    escribir 1"), [chained, "1:10"]);
    assert.deepEqual(syntaxError("x = (1 == 2 == 3)"), [chained, "1:13"]);
    assert.deepEqual(syntaxError("x = 1 + no VERDAD"), [
        "«no» se aplica a toda la comparación. Para usarlo dentro de otra operación, enciérralo entre paréntesis.", "1:9"
    ]);
    assert.equal(tryParseSource("x = [1 < 2, 3 < 4]").ok, true);
});

test("una variable con algo delante de su nombre se explica, y un producto no se confunde con ella", () => {
    const explain = name => `Una variable se crea sólo con su nombre, sin nada delante: «${name} = …».`;

    for (const [line, name] of [["entero x = 5", "x"], ["Entero32 total = 0", "total"], ["Entero32 *p = Reservar(Entero32, 3)", "p"]]) {
        assert.deepEqual(syntaxError(line), [explain(name), "1:1"], line);
    }
    assert.deepEqual(syntaxError("Nodo", "    clave: Entero32", "Nodo *x = NULO"), [explain("x"), "3:1"]);
    assert.deepEqual(syntaxError("a * b = 6"), ["Después de «a» se esperaba «(», «[» o «=», pero se encontró «*».", "1:3"]);
    assert.deepEqual(syntaxError("hola mundo"), ["Después de «hola» se esperaba «(», «[» o «=», pero se encontró «mundo».", "1:6"]);
});

test("el léxico explica los nombres, las cadenas y lo que no se ve", () => {
    const names = " Los nombres sólo llevan letras sin acento ni «ñ», números y «_».";
    const quotes = " Las cadenas van entre comillas dobles: \"texto\".";
    const unclosed = "Falta cerrar la cadena con comillas dobles en la misma línea.";

    assert.deepEqual(lexicalError("año = 1"), ["Carácter no reconocido: «ñ»." + names, "1:2"]);
    assert.deepEqual(lexicalError("x = 'a'")[0], "Carácter no reconocido: «'»." + quotes);
    assert.deepEqual(lexicalError("x = 1 ≤ 2"), ["Carácter no reconocido: «≤». En CLRS se escribe «<=».", "1:7"]);
    assert.deepEqual(lexicalError("x = a && b"), ["Secuencia no reconocida: «&&». En CLRS se escribe «y».", "1:7"]);
    assert.deepEqual(lexicalError("si a == 1 & b"), ["Carácter no reconocido: «&». En CLRS se escribe «y».", "1:11"]);
    // Delante de un valor no une dos condiciones: se quería su dirección.
    for (const [line, place, column] of [
        ["p = &datos[1]", "datos[1]", 5], ["p = &x.clave", "x.clave", 5], ["F(1, &x)", "datos[0]", 6], ["escribir &a[i + 1]", "a[i + 1]", 10]
    ]) {
        assert.deepEqual(lexicalError(line), [`Carácter no reconocido: «&». La dirección de una posición la da «Direccion(${place})».`, `1:${column}`]);
    }
    assert.deepEqual(lexicalError("x = 1\u00a0+ 2"), [
        "Hay un carácter invisible que CLRS no reconoce (U+00A0). Bórralo o cámbialo por un espacio normal.", "1:6"
    ]);
    // La cadena termina en su línea: el error no se corre a las comillas de otra.
    assert.deepEqual(lexicalError("x = \"hola", "z = \"a\""), [unclosed, "1:5"]);
    assert.deepEqual(lexicalError("x = \"C:\\dir\\\""), [
        unclosed + " «\\\"» pone unas comillas dentro del texto; no cierra la cadena.", "1:5"
    ]);
});

test("un anidamiento imposible se informa como error del programa", () => {
    // La pila se agota en un punto u otro según el nivel, y no siempre de la misma manera.
    for (let levels = 400; levels <= 3000; levels += 100) {
        for (const [open, close] of ["()", "[]"]) {
            const [error] = tryParseSource(`x = ${open.repeat(levels)}1${close.repeat(levels)}`).errors;

            assert.equal(error.code, "CLRS_PARSER_ERROR", `${levels} ${open}`);
            assert.match(error.message, /demasiados niveles/u);
        }
    }

    assert.equal(tryParseSource("x = 1").ok, true, "El siguiente programa se analiza con normalidad");
});

test("ningún programa roto produce un mensaje largo, en inglés o con nombres internos", () => {
    const program = [
        "F(A, n)", "    para i = 1 hasta n paso 2", "        A[i] = (A[i] + 1) * f(i, [1, 2])",
        "    si no (n == 0) y VERDAD", "        leer A[1], n", "    sino",
        "        escribir \"a\", -n ^ 2", "    retornar NULO", "F([1], 2)"
    ].join("\n");
    const source = tryParseSource(program);

    assert.equal(source.ok, true);

    // Quita o repite cada símbolo del programa, uno a la vez.
    for (const { image, startOffset, endOffset } of source.value.tokens) {
        for (const replacement of ["", `${image} ${image}`, ")", "("]) {
            const broken = program.slice(0, startOffset) + replacement + program.slice(endOffset + 1);

            for (const error of tryParseSource(broken).errors) {
                assert.ok(error.message.length > 0 && error.message.length < 160, `${error.message}\n${broken}`);
                assert.doesNotMatch(error.message, /undefined|DENT>|dentación»|Expecting|but found|\n/u);
                assert.ok(error.location?.startLine >= 1, broken);
            }
        }
    }
});

test("los programas dañados al azar dan errores ordenados, en español y dentro del texto", () => {
    const service = new LanguageDiagnosticsService();
    const random = createRandom(7);
    const pick = items => items[Math.floor(random() * items.length)];
    const pieces = [..."()[],=+-*/%^<>!\"\\ \n:.1ay_ñ", "    ", "si ", "sino", "para ", "retornar ", "NULO", "//", "/*", "*/", "incluir ", "\n    ", " y "];
    let wrong = 0;

    for (let round = 0; round < 900; round += 1) {
        let source = pick(complexityReferenceCatalog).source;

        for (let change = 0; change <= random() * 3; change += 1) {
            const start = Math.floor(random() * source.length);
            const end = random() < 0.5 ? start : start + Math.floor(random() * 12);

            source = source.slice(0, start) + (random() < 0.7 ? pick(pieces) : "") + source.slice(end);
        }

        const lines = source.split("\n");
        const { diagnostics } = service.analyze(source);
        const places = diagnostics.map(({ location }) => location.startLine * 1000 + location.startColumn);

        wrong += diagnostics.length > 0 ? 1 : 0;
        assert.deepEqual(places, [...places].sort((left, right) => left - right), source);

        for (const { message, location } of diagnostics) {
            const { startLine, startColumn, endLine, endColumn } = location;

            assert.ok(startLine >= 1 && startLine <= endLine && endLine <= lines.length, source);
            assert.ok(startColumn >= 1 && endColumn <= lines[endLine - 1].length, source);
            assert.ok(startLine < endLine || startColumn <= endColumn, source);
            assert.doesNotMatch(message.replace(/«[^»]*»/gu, ""), /undefined|\bnull\b|EOL|DENT|Expecting|expected/u);
        }
    }

    assert.ok(wrong > 600, String(wrong));
});

function createRandom(seed) {
    let state = seed;

    return () => {
        state = Math.imul(state ^ (state >>> 15), 2246822519) + 0x6D2B79F5 | 0;
        return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
    };
}

test("una cadena larga se recorta en el mensaje", () => {
    const [message] = syntaxError(`x = 1 "${"a".repeat(500)}"`);

    assert.match(message, /«"a{39}…»\.$/u);
});

test("el lexer describe caracteres desconocidos en español", () => {
    const result =
        tryParseSource("dato = @");
    const error = result.errors[0];

    assert.equal(error.phase, "lexer");
    assert.equal(
        error.message,
        "Carácter no reconocido: «@»."
    );
    assert.equal(
        formatLanguageError(error),
        [
            "[Error léxico] Carácter no reconocido: «@».",
            "Línea 1, columna 8"
        ].join("\n")
    );
});

test("la terminal conserva la estética CLRS para errores del usuario", () => {
    const result =
        tryParseSource("escribir ,");
    const formatted =
        formatTerminalError(
            result.errors[0],
            {
                displayName:
                    "programa.clrs",
                stream: {
                    isTTY: false
                },
                environment: {}
            }
        );

    assert.match(
        formatted,
        /^● CLRS Runtime\n────────────────────────────────────────────────────────────\n▶ programa\.clrs/
    );
    assert.match(
        formatted,
        /✕ Error de sintaxis/
    );
    assert.match(
        formatted,
        /Línea 1, columna 10/
    );
    assert.match(
        formatted,
        /✕ Estado: No ejecutado$/
    );
    assert.doesNotMatch(
        formatted,
        /Expecting|but found|Status:|\u001b\[/u
    );
});

test("los errores internos separan el mensaje público del log técnico", () => {
    const cause = new Error(
        "Native implementation failure"
    );
    const error = new TranspilerError(
        "Generator invariant failed.",
        null,
        { cause }
    );
    const publicMessage =
        formatLanguageError(error);
    const developerMessage =
        formatDeveloperError(error);

    assert.match(
        publicMessage,
        /Ocurrió un error interno al generar el programa/
    );
    assert.doesNotMatch(
        publicMessage,
        /Generator invariant|Native implementation/
    );
    assert.match(
        developerMessage,
        /Generator invariant failed/
    );
    assert.match(
        developerMessage,
        /Native implementation failure/
    );
    assert.match(
        developerMessage,
        /\[developer\]\[transpiler\]/
    );
});

test("ConsolePresenter oculta detalles internos salvo en modo de depuración", () => {
    const publicOutput = [];
    const developerOutput = [];
    const error = new TranspilerError(
        "Unsupported emitter state."
    );
    const presenter =
        new ConsolePresenter({
            logger: {
                log(message) {
                    publicOutput.push(message);
                },
                error(message) {
                    publicOutput.push(message);
                }
            },
            developerLogger: {
                error(message) {
                    developerOutput.push(message);
                }
            },
            debug: false
        });

    presenter.present(
        {
            ok: false,
            value: null,
            errors: [error]
        },
        {
            displayName:
                "programa.clrs"
        }
    );

    assert.equal(publicOutput.length, 1);
    assert.doesNotMatch(
        publicOutput[0],
        /Unsupported emitter state/
    );
    assert.deepEqual(developerOutput, []);

    presenter.debug = true;
    presenter.present({
        ok: false,
        value: null,
        errors: [error]
    });

    assert.match(
        developerOutput[0],
        /Unsupported emitter state/
    );
});

test("NodeProgramRunner reenvía un error controlado y traduce el estado", async () => {
    const childProcess =
        new EventEmitter();
    childProcess.stderr =
        new EventEmitter();
    const standardOutput = [];
    const standardError = [];
    let runtimeError = null;
    const runner =
        new NodeProgramRunner({
            spawn(command, args, options) {
                assert.equal(command, "node");
                assert.deepEqual(
                    args,
                    ["temporal.js"]
                );
                assert.deepEqual(
                    options.stdio,
                    [
                        "inherit",
                        "inherit",
                        "pipe"
                    ]
                );

                queueMicrotask(() => {
                    childProcess.stderr.emit(
                        "data",
                        "✕ Error de ejecución\n\n" +
                        "  Mensaje controlado.\n" +
                        "  Línea 8, columna 13"
                    );
                    childProcess.emit(
                        "close",
                        70,
                        null
                    );
                });

                return childProcess;
            },
            fileEmitter: {
                async remove() {}
            },
            logger: {
                log(message) {
                    standardOutput.push(
                        message
                    );
                },
                error(message) {
                    standardError.push(
                        message
                    );
                }
            }
        });

    await assert.rejects(
        () => runner.run({
            displayName:
                "programa.clrs",
            programPath:
                "temporal.js"
        }),
        error => {
            runtimeError = error;

            return (
                error.presented === true &&
                error.exitCode === 70
            );
        }
    );

    assert.deepEqual(
        runtimeError.location,
        {
            startLine: 8,
            startColumn: 13,
            endLine: 8,
            endColumn: 13
        }
    );

    assert.match(
        standardOutput[0],
        /CLRS Runtime/
    );
    assert.match(
        standardError[0],
        /Mensaje controlado/
    );
    assert.match(
        standardOutput[1],
        /Estado: Error/
    );
});

test("el CLI muestra errores sintácticos con el formato público completo", async () => {
    const execution = await runCli([
        "Principal(",
        "    escribir 1"
    ].join("\n"));

    assert.equal(execution.exitCode, 1);
    assert.match(
        execution.stderr,
        /CLRS Runtime/
    );
    assert.match(
        execution.stderr,
        /✕ Error de sintaxis/
    );
    assert.match(
        execution.stderr,
        /Estado: No ejecutado/
    );
    assert.doesNotMatch(
        execution.stderr,
        /Expecting|but found|Status:/
    );
});

test("el runtime oculta el TypeError nativo y lo conserva en modo de desarrollo", async () => {
    const sourceCode = [
        "Principal()",
        "    dato = 1",
        "    Math(dato)"
    ].join("\n");
    const publicExecution =
        await runCli(sourceCode);
    const debugExecution =
        await runCli(
            sourceCode,
            { debug: true }
        );

    assert.equal(
        publicExecution.exitCode,
        1
    );
    assert.match(
        publicExecution.stderr,
        /«Math» no es una función, así que no se puede llamar\./
    );
    assert.match(
        publicExecution.stderr,
        /Línea 3, columna 5/
    );
    assert.doesNotMatch(
        publicExecution.stderr,
        /TypeError|is not a function/
    );
    assert.match(
        publicExecution.stdout,
        /Estado: Error/
    );

    assert.equal(
        debugExecution.exitCode,
        1
    );
    assert.match(
        debugExecution.stderr,
        /\[developer\]\[runtime\]/
    );
    assert.match(
        debugExecution.stderr,
        /TypeError/
    );
    assert.match(
        debugExecution.stderr,
        /CLRS location: line 3, column 5/
    );
});

test("LanzarError conserva el mensaje escrito por el usuario", async () => {
    const execution =
        await runCli([
            "incluir \"clrs.lib.std\"",
            "Principal()",
            "    LanzarError(\"No se encontró una solución\")"
        ].join("\n"));

    assert.equal(execution.exitCode, 1);
    assert.match(
        execution.stderr,
        /No se encontró una solución/
    );
    assert.match(
        execution.stderr,
        /Línea 3, columna 5/
    );
    assert.match(
        execution.stdout,
        /Estado: Error/
    );
    assert.doesNotMatch(
        execution.stderr,
        /CLRSUserError|at Principal/
    );
});

test("un error propagado conserva la ubicación interna de la función", async () => {
    const execution =
        await runCli([
            "FALLA()",
            "    dato = 1",
            "    dato()",
            "",
            "Principal()",
            "    FALLA()"
        ].join("\n"));

    assert.equal(execution.exitCode, 1);
    assert.match(
        execution.stderr,
        /Línea 3, columna 5/
    );
    assert.doesNotMatch(
        execution.stderr,
        /Línea 6, columna 5/
    );
});

test("las condiciones repetidas restauran su ubicación antes de reevaluarse", async () => {
    const execution =
        await runCli([
            "incluir \"clrs.lib.std\"",
            "Principal()",
            "    A = [2, 1]",
            "    mientras Ordenar(A)",
            "        escribir \"vuelta\"",
            "        A = 1"
        ].join("\n"));

    assert.equal(execution.exitCode, 1);
    assert.match(execution.stdout, /\nvuelta\n/u);
    assert.match(
        execution.stderr,
        /«Ordenar» necesita un arreglo, y recibió un número\.\s+Línea 4, columna 14/
    );
});


async function runCli(
    sourceCode,
    options = {}
) {
    const temporaryDirectory =
        await mkdtemp(
            path.join(
                os.tmpdir(),
                "clrs-localization-"
            )
        );
    const sourcePath =
        path.join(
            temporaryDirectory,
            "programa.clrs"
        );

    try {
        await writeFile(
            sourcePath,
            sourceCode,
            "utf8"
        );

        return await executeProcess(
            process.execPath,
            [
                path.join(
                    projectRoot,
                    "src",
                    "compiler",
                    "CliEntry.js"
                ),
                sourcePath
            ],
            {
                cwd: projectRoot,
                env: {
                    ...process.env,
                    CLRS_DEBUG:
                        options.debug
                            ? "1"
                            : "0"
                }
            }
        );
    } finally {
        await rm(
            temporaryDirectory,
            {
                recursive: true,
                force: true
            }
        );
    }
}

function executeProcess(
    command,
    args,
    options
) {
    return new Promise(
        (resolve, reject) => {
            const child = spawn(
                command,
                args,
                {
                    ...options,
                    stdio: [
                        "ignore",
                        "pipe",
                        "pipe"
                    ]
                }
            );
            let stdout = "";
            let stderr = "";

            child.stdout.on(
                "data",
                chunk => {
                    stdout += String(chunk);
                }
            );
            child.stderr.on(
                "data",
                chunk => {
                    stderr += String(chunk);
                }
            );
            child.once("error", reject);
            child.once(
                "close",
                (exitCode, signal) => {
                    resolve({
                        exitCode,
                        signal,
                        stdout,
                        stderr
                    });
                }
            );
        }
    );
}
