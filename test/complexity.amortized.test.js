import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";
import { ruleLabel } from "../src/complex/report/ScenarioBounds.js";

const cursor = `F(n)
    j = 0
    para i = 1 hasta n
        mientras j < i
            j = j + 1`;
const independent = `F(n, m)
    j = 0
    para i = 1 hasta n
        mientras j < m
            j = j + 1`;
const stack = `F(A[])
    pila = []
    t = 0
    para i = 0 hasta Longitud(A) - 1
        mientras t > 0 y pila[t - 1] > A[i]
            t = t - 1
        pila[t] = A[i]
        t = t + 1`;
const counter = `F(n, m)
    B = []
    para j = 0 hasta m - 1
        B[j] = 0
    para i = 1 hasta n
        j = 0
        mientras j < m y B[j] == 1
            B[j] = 0
            j = j + 1
        si j < m
            B[j] = 1`;
const capacity = `F(n)
    capacidad = 1
    para i = 1 hasta n
        si i > capacidad
            para j = 1 hasta capacidad
                escribir j
            capacidad = capacidad * 2`;
const copy = `F(n)
    A = []
    para i = 1 hasta n
        Agregar(A, i)
        B = Copiar(A)`;
const insertion = `F(n)
    A = []
    para i = 1 hasta n
        Insertar(A, 0, i)`;
const pop = `F(A[])
    mientras Longitud(A) > 0
        Eliminar(A, Longitud(A) - 1)`;
const shift = pop.replace("Longitud(A) - 1", "0");
const arrayStack = `F(A[])
    L = []
    para i = 0 hasta Longitud(A) - 1
        mientras Longitud(L) > 0 y L[Longitud(L) - 1] > A[i]
            Eliminar(L, Longitud(L) - 1)
        Agregar(L, A[i])`;

function analyze(source, functionName = "F") {
    const { report, summary, termination } = analyzeCoverageCase({
        source, functionName, scenario: "both"
    });
    const { scenarios } = summary.functions.find(fn => fn.name === functionName);
    return { ...scenarios, termination, node: report.statementsCost.at(-1) };
}

function tight(source, expected, name = "F") {
    const result = analyze(source, name);
    for (const claim of [result.best, result.worst]) {
        assert.equal(claim.outcome, "exact", source);
        assert.equal(claim.notation, "O(" + expected + ")", source);
        assert.deepEqual(claim.conditions, []);
    }
    return result.node;
}

test("el recorrido compartido se cobra una vez, no una vez por vuelta exterior", () => {
    const node = tight(cursor, "n");
    assert.deepEqual(node.amortized.rules, ["aggregate"]);
    assert.equal(node.scenarioAsymptoticAnalysis.rules.worst, "amortized-work");
    assert.match(ruleLabel("amortized-work"), /secuencia/u);
    assert.ok(node.scenarioAsymptoticAnalysis.evidence.some(s => s.includes("sin reiniciarse")));
    assert.match(node.expression, /i - j/u);
    assert.equal(Object.keys(node).includes("amortized"), false);
    tight(cursor.replace("j + 1", "j + 3"), "n");
    tight(`F(n)
    i = 0
    j = 0
    mientras i < n
        mientras j < n
            j = j + 1
        i = i + 1`, "n");
    tight(`F(A[], n)
    j = 0
    para i = 0 hasta n - 1
        mientras j < n y A[j] < A[i]
            j = j + 1`, "n");
});

test("los presupuestos de dos recorridos independientes se suman y se instancian", () => {
    tight(independent, "n + m");
    tight(`F(n, m)
    j = m
    para i = 1 hasta n
        mientras j > 0
            j = j - 1`, "n + m");
    const caller = independent + "\nG(m)\n    F(";
    tight(caller + "0, m)", "1", "G");
    tight(caller + "3, m)", "m", "G");
    tight(cursor + "\nG(k)\n    F(k * k)", "k^2", "G");
});

test("una entrada no obliga a consumir un presupuesto protegido por los datos", () => {
    const result = analyze(independent.replace("j < m", "j < m y i > n"));
    assert.notEqual(result.worst.outcome, "exact");
    assert.notEqual(result.best.outcome, "exact");
});

test("la reinicialización distingue el recorrido triangular del acumulado", () => {
    const reset = `F(n)
    para i = 1 hasta n
        j = 0
        mientras j < i
            j = j + 1`;
    assert.equal(tight(reset, "n^2").amortized, undefined);
    for (const source of [
        cursor + "\n        j = 0",
        cursor + "\n        si i > 4\n            j = 0",
        cursor.replace("j + 1", "j + 1\n            retornar j"),
        cursor.replace("j + 1", "j + 1\n            para k = 1 hasta n\n                escribir k")
    ]) assert.equal(analyze(source).node.amortized, undefined, source);
});

test("potencial de un tope lógico con extracciones condicionales y créditos acotados", () => {
    const node = tight(stack, "n");
    assert.deepEqual(node.amortized.rules, ["potential"]);
    tight(stack.replace("t + 1", "t + 2"), "n");
    tight(`F(A[], n)
    t = 0
    para i = 1 hasta n
        si A[i - 1] > 0
            t = t + 1
        sino
            mientras t > 0
                t = t - 1`, "n");
    assert.equal(analyze(stack.replace("t + 1", "i + 1")).node.amortized, undefined);
    assert.equal(analyze(stack.replace("t + 1", "t + i")).node.amortized, undefined);
});

test("reiniciar el índice permite una cota acumulada sólo al consumir las marcas", () => {
    assert.deepEqual(tight(counter, "n + m").amortized.rules, ["consumed-marks"]);
    tight(counter.replaceAll("B[j] = 0", "B[j] = FALSO")
        .replace("B[j] = 1", "B[j] = VERDAD").replace("== 1", "== VERDAD"), "n + m");
    const clear = "B[j] = 0\n            j";
    for (const source of [
        counter.replace(clear, "B[j] = 1\n            j"),
        counter.replace(clear, "B[j + 1] = 0\n            j"),
        counter.replace("B = []", "B = []\n    X = B").replace(clear,
            "B[j] = 0\n            X[j] = 1\n            j")
    ]) assert.equal(analyze(source).node.amortized, undefined, source);
});

test("una reconstrucción geométrica se paga con el recorrido, no con cada inserción", () => {
    assert.deepEqual(tight(capacity, "n").amortized.rules, ["geometric-rebuild"]);
    tight(capacity.replace("* 2", "* 3"), "n");
    tight(capacity.replace("> capacidad", "== capacidad"), "n");
    const additive = tight(capacity.replace("* 2", "+ 1"), "n^2");
    assert.deepEqual(additive.amortized.rules, ["additive-rebuild"]);
    for (const source of [
        capacity.replace("* 2", "+ 0"),
        capacity.replace("> capacidad", "> 0"),
        capacity + "\n        capacidad = 1",
        capacity.replace("escribir j", "escribir Copiar([1, 2])")
    ]) assert.equal(analyze(source).node.amortized, undefined, source);
});

test("el trabajo de copia no desaparece en el costo amortizado de agregar", () => {
    assert.deepEqual(tight(copy, "n^2").amortized.rules, ["container-series"]);
    tight(insertion, "n^2");
    tight(insertion.replace("0, i", "Longitud(A), i"), "n");
    tight(copy.replace("B = Copiar(A)", "Eliminar(A, 0)"), "n");
    tight(`F(A[], n)
    para i = 1 hasta n
        Agregar(A, i)
        B = Copiar(A)`, "n m + n^2");
});

test("si el tamaño puede cambiar por otro nombre o por una llamada no se extrapola", () => {
    for (const source of [
        `F(n)
    A = []
    X = A
    para i = 1 hasta n
        Agregar(A, i)
        B = Copiar(A)
        Agregar(X, i)`,
        `F(A[], n)
    para i = 1 hasta n
        Agregar(A, i)
        A = []
        B = Copiar(A)`,
        `F(A[], n)
    j = 0
    X = A
    para i = 0 hasta n - 1
        mientras j < Longitud(A) y A[j] < A[i]
            j = j + 1
        X[n * n] = 1`,
        copy.replace("Agregar(A, i)", "si i > 1\n            Agregar(A, i)"),
        "COSTO(n)\n    para j = 1 hasta n\n        escribir j\n" +
            cursor + "\n        COSTO(n)"
    ]) assert.equal(analyze(source).node.amortized, undefined, source);
});

test("el descenso por longitud separa extracciones de cola y desplazamientos de cabeza", () => {
    for (const [source, order] of [[pop, "n"], [shift, "n^2"]]) {
        const node = tight(source, order);
        const termination = node.instructions[0].iterationAnalysis.termination;
        assert.equal(termination.guaranteed, true);
        assert.equal(termination.rankingKind, "remaining-elements");
    }
    tight(pop.replace("Longitud(A) > 0", "0 < Longitud(A)"), "n");
    tight(pop.replace("Longitud(A) - 1", "-1"), "n");
    tight(pop.replace("Longitud(A) > 0", "Longitud(A) != 0"), "n");
    tight(pop.replace("Longitud(A) > 0", "Longitud(A) >= 1"), "n");
});

test("una reinserción o un índice de borrado no demostrado impiden certificar el vaciado", () => {
    for (const source of [
        pop + "\n        Agregar(A, 1)",
        `F(A[])
    B = A
    mientras Longitud(A) > 0
        Eliminar(A, Longitud(A) - 1)
        Agregar(B, 1)`,
        pop.replace("Longitud(A) - 1", "Longitud(A)"),
        pop.replace("Longitud(A) > 0", "Longitud(A) >= 0")
    ]) {
        const result = analyze(source);
        assert.equal(result.node.amortized, undefined, source);
        assert.notEqual(result.worst.outcome, "exact", source);
    }
});

test("cada inserción aporta un crédito para una extracción posterior, no un desplazamiento", () => {
    assert.deepEqual(tight(arrayStack, "n").amortized.rules, ["stack-potential"]);
    const front = arrayStack.replace("Eliminar(L, Longitud(L) - 1)", "Eliminar(L, 0)");
    assert.equal(analyze(front).node.amortized, undefined);
});

test("el oráculo empírico distingue recorridos y reconstrucciones de trabajo cuadrático", async () => {
    for (const [source, input, linear] of [
        [cursor, n => [n], true],
        [counter, n => [n, n], true],
        [capacity.replace("escribir j", "v = j"), n => [n], true],
        [capacity.replace("escribir j", "v = j").replace("* 2", "+ 1"), n => [n], false],
        [arrayStack, n => [Array.from({ length: n }, (_, i) => n - i)], true],
        [copy, n => [n], false],
        [pop, n => [Array(n).fill(0)], true],
        [pop.replace("Longitud(A) - 1", "-1"), n => [Array(n).fill(0)], true],
        [shift, n => [Array(n).fill(0)], false]
    ]) {
        const compiled = await compileMeasuredFunction(source, "F");
        const small = await compiled.invoke(input(48));
        const large = await compiled.invoke(input(192));
        assert.equal(small.status, "returned", source);
        assert.equal(large.status, "returned", source);
        const ratio = large.steps / small.steps;
        assert.ok(linear ? ratio > 3 && ratio < 5 : ratio > 11 && ratio < 17, source + ": " + ratio);
        if (source === shift) assert.equal(large.librarySteps, 192 * 191 / 2);
    }
});
