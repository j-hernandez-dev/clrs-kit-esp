import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

const fibonacci = `F(n)
    si n == 0
        retornar 0
    si n == 1
        retornar 1
    retornar F(n - 1) + F(n - 2)`;
const first = `F(n, m)
    si n <= 0 o m <= 0
        retornar 1
    retornar F(n - 1, m - 1)`;
const phases = `F(n, m)
    si n <= 0 y m <= 0
        retornar 1
    si n > 0
        retornar F(n - 1, m)
    retornar F(n, m - 1)`;
const choice = `F(n, k)
    si n <= 1
        retornar 1
    si k > 0
        retornar F(n - 1, k)
    retornar F(Piso(n / 2), k)`;
const pivot = `P(p, r)
    escribir p
    si p <= r
        si p > 1
            retornar r
    retornar p
F(p, r)
    si p >= r
        retornar 0
    q = P(p, r)
    retornar F(p, q - 1) + F(q + 1, r)`;

function analyze(source, functionName = "F") {
    const { report, summary } = analyzeCoverageCase({ source, functionName, scenario: "both" });
    const fn = summary.functions.find(entry => entry.name === functionName);
    const input = report.recurrenceInputAnalysis.getFunction("T" + functionName);
    return { ...fn.scenarios, input, node: report.statementsCost.at(-1) };
}

function orders(source, best, worst = best, name = "F") {
    const result = analyze(source, name);
    for (const [value, expected] of [[result.best, best], [result.worst, worst]]) {
        assert.equal(value.outcome, "exact", source);
        assert.equal(value.notation, "O(" + expected + ")", source);
        assert.deepEqual(value.conditions, []);
    }
    return result;
}

test("la frontera entera cubre todas las ramas de Fibonacci, no las convierte en alternativas", () => {
    const result = orders(fibonacci, "1.618034^n");
    assert.equal(result.node.recurrenceAnalysis.method, "characteristic-root");
    assert.ok(result.input.soundness.evidence.some(s => s.includes("consecutivos")));
    orders(`F(n)
    si n == 0 o n == 1
        retornar 1
    retornar F(n - 2)`, "n");
});

test("un hueco, una base imposible y una base condicionada por datos no garantizan terminar", () => {
    for (const source of [
        fibonacci.replace("n == 1", "n == 2"),
        fibonacci.replace("n == 0", "n == 0 y n > 0"),
        `F(n, x)
    si n == 0
        retornar 0
    si n == 1 y x > 0
        retornar 1
    retornar F(n - 1, x) + F(n - 2, x)`,
        `F(n)
    si n == 0 o n == 3
        retornar 1
    retornar F(n - 2)`
    ]) {
        const result = analyze(source);
        assert.equal(result.input.soundness.terminationProven, false, source);
        assert.equal(result.best.outcome, "unknown");
        assert.equal(result.worst.outcome, "unknown");
    }
});

test("la frontera comprueba todos los saltos de una unión SSA sin cambiar el resumen de progreso", () => {
    const source = `F(n, k)
    si n == 0
        retornar 0
    x = 0
    si k > 0
        x = n - 1
    sino
        x = n - 2
    retornar F(x, k)`;
    const result = analyze(source);
    const { kind, amount } = result.input.calls.find(c => c.recursive).relation;
    assert.deepEqual({ kind, amount }, { kind: "decrement", amount: 1 });
    assert.equal(result.worst.outcome, "unknown");
    const complete = analyze(source.replace("n == 0", "n == 0 o n == 1"));
    assert.equal(complete.input.soundness.terminationProven, true);
    assert.equal(complete.worst.notation, "O(n)");
});

test("el primer agotamiento usa el mínimo, el agotamiento completo la suma", () => {
    assert.equal(orders(first, "min(n, m)").input.measure.aggregation, "min");
    orders(first.replace(" o ", " y "), "n + m");
    orders(first.replace("retornar F", "retornar 1 + F"), "min(n, m)");
    assert.equal(orders(phases, "n + m").input.measure.aggregation, "sum");
    orders(phases.replace("n - 1", "n - 3").replace("m - 1", "m - 2"), "n + m");
});

test("el llamador sustituye cada componente de la medida conjunta", () => {
    orders(first + `
G(x, z)
    retornar F(x * x, z)`, "min(x^2, z)", "min(x^2, z)", "G");
});

test("no basta con disminuir una coordenada ya agotada", () => {
    const result = analyze(first.replace(" o ", " y ").replace("m - 1", "m"));
    assert.notEqual(result.input.measure?.kind, "joint");
    assert.equal(result.worst.outcome, "unknown");
});

test("los datos pueden elegir distintos saltos o divisores sin modificar el orden", () => {
    orders(`F(A[], i)
    si i >= Longitud(A)
        retornar 0
    si A[i] == 0
        retornar F(A, i + 1)
    retornar F(A, i + 2)`, "n");
    orders(choice.replace("n - 1", "Piso(n / 3)"), "log n");
    orders(choice.replace("Piso(n / 2)", "n - 2"), "n");
});

test("selector invariable: se pueden repetir la división y el descenso aditivo", () => {
    const result = orders(choice, "log n", "n");
    assert.equal(result.input.soundness.descent, "stable-selector");
});

test("cada llamador fija su propio selector sin alterar el orden general ni compartir resultados", () => {
    const call = choice + "\nG(n)\n    retornar ";
    orders(call + "F(n, 0)", "log n", "log n", "G");
    orders(call + "F(n, 1)", "n", "n", "G");
    orders(call + "F(n, 0) + F(n, 1)", "n", "n", "G");
    orders(call + "F(n, 1) + F(n, 0)", "n", "n", "G");
});

test("selector modificado: sólo quedan cotas si no se acredita repetibilidad", () => {
    const result = analyze(choice.replace("n - 1, k", "n - 1, 0"));
    assert.equal(result.best.outcome, "lower-bound");
    assert.equal(result.best.notation, "O(log n)");
    assert.equal(result.worst.outcome, "upper-bound");
    assert.equal(result.worst.notation, "O(n)");
});

test("una división entera no alcanza una base estrictamente negativa", () => {
    const invalid = analyze(choice.replace("n <= 1", "n < 0"));
    assert.equal(invalid.input.soundness.boundaryCompatible, false);
    assert.equal(invalid.worst.outcome, "unknown");
    orders(choice.replace("n <= 1", "n == 0 o n == 1"), "log n", "n");
});

test("la paridad fuerza una división cada dos pasos sólo si la resta es impar", () => {
    const periodic = choice.replace("k > 0", "n % 2 == 0");
    orders(periodic, "log n");
    assert.notEqual(analyze(periodic.replace("n - 1", "n - 2")).input.soundness.descent, "periodic-descent");
});

test("dos partes complementarias con trabajo constante cuestan Θ(n) para cualquier pivote", () => {
    const result = orders(pivot, "n");
    assert.equal(result.node.recurrenceAnalysis.method, "conserved-split");
    const repeated = analyze(pivot.replace("q + 1, r", "p, q - 1"));
    assert.notEqual(repeated.node.recurrenceAnalysis.method, "conserved-split");
    assert.notEqual(repeated.worst.outcome, "exact");
});

test("el trabajo logarítmico en cada partición separa las dos cotas", () => {
    const source = pivot.replace("    q = P", `    i = 1
    mientras i < r - p + 1
        i = i * 2
    q = P`);
    const result = analyze(source);
    assert.equal(result.best.outcome, "lower-bound");
    assert.equal(result.best.notation, "O(n)");
    assert.equal(result.worst.outcome, "upper-bound");
    assert.equal(result.worst.notation, "O(n log n)");
});

test("el código CLRS compilado confirma las dos familias y el primer agotamiento", async () => {
    const branch = await compileMeasuredFunction(choice, "F");
    const pair = await compileMeasuredFunction(first, "F");
    async function steps(compiled, ...args) {
        const execution = await compiled.invoke(args);
        assert.equal(execution.status, "returned");
        return execution.steps;
    }
    const linear = await steps(branch, 64, 1);
    const log = await steps(branch, 64, 0);
    assert.ok(await steps(branch, 256, 1) > 3 * linear);
    assert.ok(await steps(branch, 256, 0) < 2 * log);
    assert.equal(await steps(pair, 20, 80), await steps(pair, 20, 160));
    assert.equal(await steps(pair, 20, 80), await steps(pair, 80, 20));
});
