import test from "node:test";
import assert from "node:assert/strict";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { createInputWitnessOracles } from "../src/complex/scenario/InputWitness.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

const guarded = (parameters, condition, size = "n") =>
    `F(${parameters})
    si ${condition}
        para j = 0 hasta ${size} - 1
            escribir j`;

const progression = `F(A[])
    para i = 0 hasta Longitud(A) - 2
        si A[i] + 2 != A[i + 1]
            retornar 1
    retornar 0`;

function analyze(source) {
    const { report, summary } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const { witnesses } = report.statementsCost.at(-1).scenarioAsymptoticAnalysis;
    return { ...summary.functions[0].scenarios, witnesses, report };
}

function tight(source, best = "1", worst = "n") {
    const result = analyze(source);
    for (const [scenario, order] of [[result.best, best], [result.worst, worst]]) {
        assert.equal(scenario.outcome, "exact", source);
        assert.equal(scenario.notation, "O(" + order + ")", source);
        assert.deepEqual(scenario.conditions, []);
    }
    return result;
}

function families(source) {
    const declaration = parseSource(source).ast.statements[0];
    return createInputWitnessOracles(declaration).filter(oracle => oracle.id.startsWith("familia-"));
}

test("las relaciones se satisfacen con una sola asignación de datos en todo el recorrido", () => {
    for (const [params, condition, label] of [
        ["a, b, c, n", "a < b y b < c", "a = -1, b = 0, c = 1"],
        ["a, b, n", "a y no b", "a = VERDAD, b = FALSO"],
        ["a, b, n", "a + 3 == b y b == 10", "a = 7, b = 10"],
        ["x, n", "2 * x == 6", "x = 3"],
        ["x, n", "x == n + 1", "x = n + 1"],
        ["A[], B[], n", "A[0] < B[0]", "A[posición] = -1, B[posición] = 0"]
    ]) {
        const { witnesses, report } = tight(guarded(params, condition));
        assert.equal(witnesses.worst.label, label);
        assert.ok(presentCostLines(report)[0].hover.includes("Entrada testigo: " + label));
    }
    tight(guarded("a, b, n", "(a y no b) o (no a y b)"));
    tight(guarded("x, n", "x > 2 y x < 7"));
    tight(guarded("x, n", "x == 3 o x == 6"));
    const result = tight(guarded("A[], x", "x == Longitud(A) - 1", "Longitud(A)"));
    assert.equal(result.witnesses.worst.label, "x = Longitud(A) - 1");
});

test("una regla por posición cubre la familia completa, no una muestra de índices", async () => {
    const { witnesses } = tight(progression);
    assert.equal(witnesses.best.label, "A[posición] = posición");
    assert.equal(witnesses.worst.label, "A[posición] = 2·posición");
    const shift = tight(progression.replace("A[i] + 2 != A[i + 1]", "A[i] != i + 1"));
    assert.equal(shift.witnesses.worst.label, "A[posición] = posición + 1");
    const compiled = await compileMeasuredFunction(progression, "F");
    for (const size of [3, 8, 16, 64, 128]) {
        for (const step of [1, 2]) {
            const input = Array.from({ length: size }, (_, i) => step * i);
            const result = await compiled.invoke([input]);
            assert.equal(result.status, "returned");
            assert.equal(result.value, step === 1 ? 1 : 0);
            assert.equal(result.steps, step === 1 ? 4 : 3 * size);
        }
    }
});

test("una contradicción no certifica el camino costoso, aunque cada átomo sea realizable", () => {
    for (const [params, condition] of [
        ["a, b, c, n", "a < b y b < c y c < a"],
        ["x, n", "x == 7 y x == 8"],
        ["x, n", "x == n + 1 y x < n"],
        ["a, b, n", "a y no a"],
        ["A[], B[], n", "A[0] < B[0] y B[0] < A[0]"]
    ]) {
        const { worst, witnesses } = analyze(guarded(params, condition));
        if (worst.outcome === "exact") assert.equal(worst.notation, "O(1)", condition);
        else assert.equal(witnesses.worst, null, condition);
    }
});

test("ni un alias, ni una escritura, ni leer conservan la progresión original", () => {
    for (const source of [
        progression.replace("    para", "    B = A\n    B[0] = 50\n    para"),
        progression.replace("        si", "        A[i] = 0\n        si"),
        progression.replace("    para", "    leer A\n    para")
    ]) {
        assert.deepEqual(families(source), []);
        assert.notEqual(analyze(source).worst.outcome, "exact");
    }
});

test("la búsqueda es determinista, acotada y no especializa dimensiones, índices ni divisores", () => {
    const program = "F(x, n)\n" + Array.from({ length: 40 }, (_, i) =>
        "    si x == " + i + "\n        escribir n").join("\n");
    const labels = () => families(program).map(oracle => oracle.label);
    const first = labels();
    assert.ok(first.length > 0 && first.length <= 12);
    assert.equal(new Set(first).size, first.length);
    assert.deepEqual(first, labels());
    assert.deepEqual(families(guarded("A[], B[]", "Longitud(A) < Longitud(B)", "Longitud(A)")), []);
    assert.deepEqual(families(guarded("x, n", "x == 0") + "\n    escribir n / x"), []);
    assert.deepEqual(families(guarded("x, A[], n", "x == 7") + "\n    escribir A[x]"), []);
    assert.deepEqual(families(guarded("x, n", "x == 0") + "\n    d = x\n    escribir n % d"), []);
    assert.deepEqual(families(guarded("x, A[], n", "x == 7") + "\n    k = x\n    j = k\n    escribir A[j]"), []);
});

test("una frontera desplazada o un intercambio conservan el testigo descendente sólo con origen probado", () => {
    const shifted = `F(A[])
    para j = 2 hasta Longitud(A)
        clave = A[j - 1]
        i = j - 1
        mientras i > 0 y A[i - 1] > clave
            A[i] = A[i - 1]
            i = i - 1
        A[i] = clave
    retornar A`;
    const swap = `F(A[])
    para j = 1 hasta Longitud(A) - 1
        i = j
        mientras i > 0 y A[i - 1] > A[i]
            t = A[i]
            A[i] = A[i - 1]
            A[i - 1] = t
            i = i - 1
    retornar A`;
    for (const source of [shifted, swap, swap.replaceAll("A", "datos").replaceAll(/\bi\b/gu, "cursor")]) {
        const { witnesses } = tight(source, "n", "n^2");
        assert.equal(witnesses.worst.id, "orden-descendente");
    }
    for (const changed of [swap.replace("t = A[i]", "t = A[i - 1]"),
        swap.replace("A[i - 1] = t", "A[i - 1] = A[i]"),
        swap.replace("t = A[i]", "t = A[i]\n            t = 0")]) {
        assert.notEqual(analyze(changed).worst.outcome, "exact", changed);
    }
});
