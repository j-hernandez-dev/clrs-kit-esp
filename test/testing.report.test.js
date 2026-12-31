import assert from "node:assert/strict";
import test from "node:test";

import { CodeCommandController } from "../extension/controllers/CodeCommandController.js";
import { TestReport } from "../extension/testing/TestReport.js";
import { createSdkDouble } from "./support/SdkDouble.js";

/** Lo que se lee en el panel de pruebas mientras se ejecuta un archivo. Es lo mismo que escribe `clrs` en la terminal. */

const createResult = (title, status, values = {}) => ({
    name: `Probar${title}`, title, caseIndex: null, caseName: null, status, message: null, location: null, output: "", durationMs: 1, ...values
});
const place = (startLine, sourceName = null) =>
    ({ sourcePath: sourceName ?? "orden.prueba.clrs", sourceName, startLine, startColumn: 5, endLine: startLine, endColumn: 9 });

/** Lo que se muestra al terminar esos resultados, sin colores, ni el encabezado, ni el tiempo. */
function present(results, { isCancelled = false } = {}) {
    const lines = [];
    const report = new TestReport("orden.prueba.clrs", text => lines.push(text.replaceAll(/\u001b\[\d+m/gu, "")));

    results.forEach(result => report.add(result));
    report.end({ results, isCancelled, durationMs: 12.4 });
    assert.match(lines[0], /^\n● Pruebas CLRS\n─+\n▶ orden\.prueba\.clrs\n$/u);

    return { text: lines.slice(1, -1).join("\n"), conclusion: lines.at(-1).split("\n")[2] };
}

test("cada resultado se distingue, y sólo se detalla el que no pasó", () => {
    const { text, conclusion } = present([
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
});

test("el resumen dice si todo salió bien", () => {
    const passed = createResult("A", "passed");
    const skipped = createResult("B", "skipped", { message: "" });
    const failed = createResult("C", "failed", { message: "x", location: place(1) });

    for (const [results, options, conclusion] of [
        [[passed], {}, "✓ 1 pasó"],
        [[passed, passed, skipped], {}, "✓ 2 pasaron y 1 omitida"],
        [[failed, failed], {}, "✕ 2 fallaron"],
        [[passed], { isCancelled: true }, "■ Cancelado: 1 pasó"],
        [[], { isCancelled: true }, "■ Cancelado"],
        [[], {}, "! Este archivo no tiene pruebas. Cada una es una función cuyo nombre empieza con «Probar» seguido de una mayúscula o un número, como «ProbarOrdenar»."]
    ]) {
        assert.equal(present(results, options).conclusion, conclusion);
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

test("▶ dice que ejecuta pruebas", async () => {
    const messages = [];
    const run = filePath => new CodeCommandController({
        capabilities: { check: () => null },
        host: { getActiveDocument: () => ({ filePath, version: 1, save: async () => true }) },
        presenter: { present() {}, info: text => messages.push(text) },
        ...createSdkDouble()
    }).runProgram();

    await run("/p/orden.prueba.clrs");
    await run("/p/orden.clrs");
    assert.deepEqual(messages, ["Ejecutando pruebas.", "Ejecutando código."]);
});
