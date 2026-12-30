import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { TerminalUI } from "../src/application/presenters/TerminalUI.js";
import { TestResultsPresenter } from "../src/application/presenters/TestResultsPresenter.js";
import { CodeCommandController } from "../extension/controllers/CodeCommandController.js";
import { readTestSteps } from "../src/testing/index.js";
import { createSdkDouble } from "./support/SdkDouble.js";

/**
 * ▶ y la terminal ejecutan las pruebas de un archivo `.prueba.clrs` y muestran
 * un resumen. El código de salida dice si alguna no pasó.
 */

const cli = fileURLToPath(new URL("../src/compiler/CliEntry.js", import.meta.url));
const TST = "incluir \"clrs.lib.tst\"\n";

const createResult = (title, status, values = {}) => ({
    name: `Probar${title}`, title, caseIndex: null, caseName: null, status, message: null, location: null, output: "", durationMs: 1, ...values
});
const place = (startLine, sourceName = null) =>
    ({ sourcePath: sourceName ?? "orden.prueba.clrs", sourceName, startLine, startColumn: 5, endLine: startLine, endColumn: 9 });

/** Lo que se muestra al terminar esos resultados, sin el encabezado ni el tiempo. */
function present(results, { isCancelled = false } = {}) {
    const lines = [];
    const presenter = new TestResultsPresenter({ logger: { log: text => lines.push(text) }, standardOutput: { isTTY: false } });

    results.forEach(result => presenter.result(result));
    const isCorrect = presenter.end({ results, isCancelled, durationMs: 12.4 });

    return { isCorrect, text: lines.slice(0, -1).join("\n"), conclusion: lines.at(-1).split("\n")[2] };
}

/** Escribe unos archivos, ejecuta el primero con la CLI y limpia. */
async function runCli(t, files, { onOutput = () => {}, args = [] } = {}) {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-pruebas-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));

    for (const [name, text] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
        writeFileSync(path.join(directory, name), text);
    }

    const child = spawn(process.execPath, [cli, path.join(directory, Object.keys(files)[0]), ...args], {
        cwd: directory, env: { ...process.env, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding("utf8").on("data", chunk => { output += chunk; onOutput(output, child); });
    }
    const exitCode = await new Promise((resolve, reject) => child.once("error", reject).once("close", resolve));

    return { exitCode, output: output.replaceAll("\r\n", "\n") };
}

// Presentación ------------------------------------------------------------------------------

test("cada resultado se distingue, y sólo se detalla el que no pasó", () => {
    const { text, conclusion, isCorrect } = present([
        createResult("Con repetidos", "passed", { output: "no se muestra" }),
        createResult("Ordenar", "failed", {
            caseIndex: 1, caseName: "invertido", message: "Se esperaba  1\nSe obtuvo    2", location: place(14), output: "uno\ndos"
        }),
        createResult("Retirar", "errored", { message: "Saldo insuficiente", location: place(5, "lib/cuenta.clrs") }),
        createResult("Ciclo", "timed-out", { message: "La prueba superó 5 segundos.", location: place(20) }),
        createResult("Con negativos", "skipped", { message: "falta decidir el orden", location: place(30) }),
        createResult("Sin motivo", "skipped", { message: "", location: place(33) })
    ]);

    assert.equal(text, [
        "✓ Con repetidos",
        "✕ Ordenar · invertido", "    Se esperaba  1", "    Se obtuvo    2", "    Línea 14, columna 5", "    Escribió:", "      uno", "      dos",
        "✕ Retirar — error", "    Saldo insuficiente", "    Archivo lib/cuenta.clrs, línea 5, columna 5",
        "✕ Ciclo — tiempo agotado", "    La prueba superó 5 segundos.", "    Línea 20, columna 5",
        "○ Con negativos — omitida: falta decidir el orden",
        "○ Sin motivo — omitida"
    ].join("\n"));
    assert.equal(conclusion, "✕ 1 falló, 1 tuvo un error, 1 agotó el tiempo, 1 pasó y 2 omitidas");
    assert.equal(isCorrect, false);
});

test("el resumen dice si todo salió bien", () => {
    const passed = createResult("A", "passed");
    const skipped = createResult("B", "skipped", { message: "" });
    const failed = createResult("C", "failed", { message: "x", location: place(1) });

    for (const [results, options, conclusion, isCorrect] of [
        [[passed], {}, "✓ 1 pasó", true],
        [[passed, passed, skipped], {}, "✓ 2 pasaron y 1 omitida", true],
        [[failed, failed], {}, "✕ 2 fallaron", false],
        [[passed], { isCancelled: true }, "■ Cancelado: 1 pasó", false],
        [[], { isCancelled: true }, "■ Cancelado", false],
        [[], {}, "! Este archivo no tiene pruebas. Cada una es una función cuyo nombre empieza con «Probar» seguido de una mayúscula o un número, como «ProbarOrdenar».", false]
    ]) {
        const actual = present(results, options);
        assert.deepEqual([actual.conclusion, actual.isCorrect], [conclusion, isCorrect]);
    }
});

test("lo que se repite o es muy largo se resume", () => {
    const failure = { message: "No se pudo cargar el programa.", location: place(3) };
    const { text } = present([
        createResult("A", "errored", failure),
        createResult("B", "errored", failure),
        createResult("C", "failed", { message: "x", location: place(9), output: Array.from({ length: 50 }, (_, index) => index).join("\n") })
    ]);

    assert.match(text, /✕ B — error\n {4}Por la misma causa\.\n✕ C/u);
    assert.match(text, /\n {6}19\n {6}… 30 líneas más$/u);
});

test("una prueba lenta se anuncia en una terminal interactiva y luego se borra", async () => {
    const written = [];
    const presenter = new TestResultsPresenter({
        logger: { log() {} },
        terminalUI: new TerminalUI({ stream: { isTTY: true, columns: 80, write: text => written.push(text) }, environment: { NO_COLOR: "1" } })
    });
    const pending = { name: "ProbarX", title: "X", caseIndex: 0, caseName: "ciclo" };

    presenter.start(pending);
    presenter.result(createResult("X", "passed"));
    assert.ok(written.every(text => !text.includes("ciclo")));
    presenter.start(pending);
    await new Promise(resolve => setTimeout(resolve, 400));
    assert.match(written.at(-1), /… X · ciclo$/u);
    presenter.result(createResult("X", "passed"));
    assert.equal(written.at(-1), "\r\u001b[2K");
});

// Terminal ----------------------------------------------------------------------------------

test("la CLI ejecuta las pruebas de un archivo y devuelve si pasaron", async t => {
    const library = "Doble(n)\n    escribir \"doble\"\n    retornar n * 2\nPrincipal()\n    escribir \"no se ejecuta\"\n";
    const header = `${TST}incluir "./lib/doble.clrs"\nincluir "clrs.lib.std"\n`;
    const [passing, failing, empty, invalid] = await Promise.all([
        // Las rutas relativas parten de la carpeta de la terminal, como en un programa normal.
        runCli(t, {
            "a.prueba.clrs": `${header}ProbarDoble()\n    AfirmarIgual(4, Doble(2))\nProbarRuta()\n    AfirmarVerdadero(ExisteArchivo("lib/doble.clrs"))\n`,
            "lib/doble.clrs": library
        }),
        runCli(t, { "a.prueba.clrs": `${header}ProbarDoble()\n    AfirmarIgual(5, Doble(2))\n`, "lib/doble.clrs": library }),
        runCli(t, { "a.prueba.clrs": `${TST}Principal()\n    escribir "no se ejecuta"\n` }),
        runCli(t, { "a.prueba.clrs": `${TST}ProbarX()\n    AfirmarIgual(1, noExiste)\n` })
    ]);

    assert.equal(passing.exitCode, 0, passing.output);
    assert.match(passing.output, /^\n● Pruebas CLRS\n─+\n▶ a\.prueba\.clrs\n\n✓ Doble\n✓ Ruta\n\n─+\n✓ 2 pasaron\n⌛︎Tiempo: \d+ ms\n/u);
    assert.equal(failing.exitCode, 1);
    assert.match(failing.output, /✕ Doble\n {4}Se esperaba {2}5\n {4}Se obtuvo {4}4\n {4}Línea 5, columna 5\n {4}Escribió:\n {6}doble\n/u);
    assert.equal(empty.exitCode, 1);
    assert.match(empty.output, /! Este archivo no tiene pruebas/u);
    assert.equal(invalid.exitCode, 1);
    assert.match(invalid.output, /✕ Error semántico\n[^]*Línea 3, columna 21/u);
    for (const { output } of [passing, failing, empty]) { assert.doesNotMatch(output, /no se ejecuta/u); }
});

test("con --trace-file la CLI entrega cada resultado con sus pasos, sin cambiar lo que muestra", async t => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "clrs-traza-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const read = name => readFileSync(path.join(directory, name), "utf8").trim().split("\n").map(line => JSON.parse(line));
    const files = { "a.prueba.clrs": `${TST}ProbarUno()\n    x = 1\n    AfirmarIgual(1, x)\nProbarDos()\n    AfirmarIgual(1, 2)\n` };
    const withoutTime = output => output.replace(/Tiempo: \d+/u, "Tiempo:");
    const [plain, traced, invalid] = await Promise.all([
        runCli(t, files),
        runCli(t, files, { args: ["--trace-file", path.join(directory, "pruebas.jsonl")] }),
        runCli(t, { "a.prueba.clrs": `${TST}ProbarUno()\n    AfirmarIgual(1, noExiste)\n` }, { args: ["--trace-file", path.join(directory, "error.jsonl")] })
    ]);

    assert.deepEqual([traced.exitCode, withoutTime(traced.output)], [plain.exitCode, withoutTime(plain.output)]);
    const [one, two, ...rest] = read("pruebas.jsonl");
    assert.deepEqual([one, two].map(({ type, result }) => [type, result.name, result.status, result.message]),
        [["test", "ProbarUno", "passed", null], ["test", "ProbarDos", "failed", "Se esperaba  1\nSe obtuvo    2"]]);
    assert.deepEqual(readTestSteps(one.result.steps).map(({ location }) => location.startLine), [2, 3, 4, 2]);
    assert.deepEqual(rest, [{ type: "start" }, { type: "end", status: "error" }]);
    assert.equal(invalid.exitCode, 1);
    assert.deepEqual(read("error.jsonl"), [{ type: "start" }, { type: "end", status: "error" }]);
});

test("un archivo que el Bloc de notas guardó con su marca inicial se ejecuta igual", async t => {
    const { exitCode, output } = await runCli(t, {
        "a.prueba.clrs": `\uFEFF${TST}incluir "./doble.clrs"\r\n\r\nProbarDoble()\r\n\tAfirmarIgual(4, Doble(2))\r\n`,
        "doble.clrs": "\uFEFFDoble(n)\r\n\tretornar n * 2\r\n"
    });

    assert.equal(exitCode, 0, output);
    assert.match(output, /✓ Doble\n/u);
});

test("con otro nombre, el archivo se ejecuta como un programa", async t => {
    const { exitCode, output } = await runCli(t, {
        "a.clrs": `${TST}ProbarX()\n    FallarPrueba("no")\nPrincipal()\n    escribir "programa"\n`
    });

    assert.equal(exitCode, 0, output);
    assert.match(output, /● CLRS Runtime\n[^]*\nprograma\n[^]*Estado: Correcto/u);
});

test("▶ dice que ejecuta pruebas", async () => {
    const messages = [];
    const run = filePath => new CodeCommandController({
        capabilities: { check: () => null },
        host: {
            getActiveDocument: () => ({ filePath, version: 1, save: async () => true }),
            withExportProgress() {}, showGeneratedPath() {}
        },
        presenter: { present() {}, info: text => messages.push(text) },
        generateJavaScriptUseCase: { execute() {} },
        ...createSdkDouble()
    }).runProgram();

    await run("/p/orden.prueba.clrs");
    await run("/p/orden.clrs");
    assert.deepEqual(messages, ["Ejecutando pruebas.", "Ejecutando código."]);
});
