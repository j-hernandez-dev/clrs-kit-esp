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
    tryParseSource
} from "../src/language/LanguageFrontend.js";

const projectRoot = path.resolve(
    fileURLToPath(
        new URL("..", import.meta.url)
    )
);

/** Mensaje y posición («línea:columna») del error de sintaxis. */
function syntaxError(...lines) {
    const [error] = tryParseSource(lines.join("\n")).errors;

    assert.equal(error.code, "CLRS_PARSER_ERROR");

    return [
        error.message,
        `${error.location.startLine}:${error.location.startColumn}`
    ];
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
    assert.deepEqual(syntaxError("x = 1 + * 2"), [
        "Después de «+» se esperaba una expresión, pero se encontró «*».", "1:9"
    ]);
    assert.deepEqual(syntaxError("x 5"), [
        "Después de «x» se esperaba «(», «[» o «=», pero se encontró «5».", "1:3"
    ]);
    assert.deepEqual(syntaxError("x ="), [
        "Después de «=» se esperaba una expresión, pero se encontró el final del archivo.", "1:3"
    ]);
    assert.deepEqual(syntaxError("leer 5"), [
        "Se esperaba un identificador, pero se encontró «5».", "1:6"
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
    assert.deepEqual(syntaxError("si x = 3", "    escribir 1"), [
        "Se encontró contenido adicional no esperado: «=».", "1:6"
    ]);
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
        "    dato()"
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
        /El programa intentó realizar una operación con un valor incompatible/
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
            "Principal()",
            "    A[0] = 1",
            "    mientras Ordenar(A)",
            "        A = 1"
        ].join("\n"));

    assert.equal(execution.exitCode, 1);
    assert.match(
        execution.stderr,
        /Línea 3, columna 14/
    );
    assert.doesNotMatch(
        execution.stderr,
        /Línea 4, columna 9/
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
