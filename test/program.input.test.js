import test from "node:test";
import assert from "node:assert/strict";
import { createInterface } from "node:readline/promises";
import { PassThrough } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";

import { buildRuntimeInput } from "../src/compiler/runtime/source/RuntimeInputSource.js";
import { runProgram } from "./support/ProgramRunner.js";

/** Lo que recibe `leer` de un archivo, de otro programa o de una terminal. */

const SUM = "total = 0\ndato = 0\npara i = 1 hasta 3\n    leer dato\n    total = total + dato\nescribir total";

test("cada «leer» toma una línea, lleguen como lleguen", async () => {
    const [together, windows, unfinished] = await Promise.all([
        runProgram(SUM, { input: "1\n2\n3\n4\n" }),
        runProgram(SUM, { input: "1\r\n2\r\n3\r\n" }),
        runProgram(SUM, { input: "1\n2\n3" })
    ]);

    for (const { status, lines, error } of [together, windows, unfinished]) {
        assert.deepEqual([status, lines, error], [0, ["> > > 6"], ""]);
    }
});

test("si la entrada termina antes, el programa lo dice en la línea que lee", async () => {
    const missing = "El programa pide un valor con «leer», pero la entrada ya terminó.";
    const [short, empty] = await Promise.all([runProgram(SUM, { input: "1\n2\n" }), runProgram("a = 0\nleer a")]);

    for (const { status, error } of [short, empty]) {
        assert.equal(status, 70);
        assert.ok(error.includes(missing), error);
        assert.doesNotMatch(error, /unsettled|await/iu);
    }
    assert.ok(short.error.endsWith("Línea 4, columna 5"), short.error);
    assert.ok(empty.error.endsWith("Línea 2, columna 1"), empty.error);
});

test("el valor leído tiene el tipo de lo que se escribió", async () => {
    const values = ["12", " -1.5 ", "VERDAD", " FALSO ", "verdad", "  dos  palabras ", "", "NULO", "1e3", "3,5"];
    const { lines } = await runProgram([
        "dato = 0", `para i = 1 hasta ${values.length}`, "    leer dato", "    escribir [dato]"
    ].join("\n"), { input: `${values.join("\n")}\n` });

    assert.deepEqual(lines.map(line => line.replace("> ", "")), [
        "[12]", "[-1.5]", "[VERDAD]", "[FALSO]", "[\"verdad\"]", "[\"  dos  palabras \"]", "[\"\"]", "[\"NULO\"]", "[1000]", "[\"3,5\"]"
    ]);
});

test("al leer una posición, su índice se calcula una sola vez", async () => {
    const { lines } = await runProgram([
        "A = [0, 0]", "llamadas = [0]", "Siguiente()", "    llamadas[0] = llamadas[0] + 1", "    retornar llamadas[0]",
        "leer A[Siguiente()]", "escribir A, llamadas[0]"
    ].join("\n"), { input: "7\n" });

    assert.deepEqual(lines, ["> [0, 7] 1"]);
});

/** Una terminal de mentira: `press` es lo que se teclea o se pega. */
function openTerminal() {
    const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => input });
    const output = Object.assign(new PassThrough(), { isTTY: true, columns: 80 });
    let shown = "";

    output.on("data", chunk => { shown += chunk; });

    return {
        read: new Function("createInterface", "input", "output", "process",
            `const runtimeGuiContext_clrs = null;\n${buildRuntimeInput("clrs")}\nreturn readValue_clrs;`)(createInterface, input, output, { env: {} }),
        async press(text) {
            await delay(5);
            input.write(text);
        },
        close: () => input.end(),
        shown: () => shown.replace(/\u001b\[[0-9;]*[A-Za-z]/gu, "")
    };
}

test("en la terminal, las líneas pegadas de una vez son de los siguientes «leer»", async () => {
    const terminal = openTerminal();
    const first = terminal.read();

    await terminal.press("uno\r2\r3");
    assert.deepEqual([await first, await terminal.read()], ["uno", 2]);

    // «3» quedó sin terminar: se puede seguir escribiendo.
    const last = terminal.read();
    await terminal.press("4\r");
    assert.equal(await last, 34);
    assert.equal(terminal.shown().replaceAll("\r", ""), "> uno\n2\n3> 34\n");
});

test("en la terminal, Ctrl+C cancela y Ctrl+D dice que no hay más datos", async () => {
    const pressed = async action => {
        const terminal = openTerminal();
        const reading = terminal.read();

        await Promise.all([action(terminal), assert.rejects(reading)]);
        return reading.catch(error => error);
    };

    assert.equal((await pressed(terminal => terminal.press("\u0003"))).clrsInputCancelled, true);
    for (const error of [await pressed(terminal => terminal.press("\u0004")), await pressed(terminal => terminal.close())]) {
        assert.equal(error.clrsInputCancelled, undefined);
        assert.match(error.message, /la entrada ya terminó/u);
    }
});
