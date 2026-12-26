import test from "node:test";
import assert from "node:assert/strict";
import { CostExpressionFactory as C } from "../src/complex/algebra/CostExpressionFactory.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { createGrowthTerm } from "../src/complex/asymptotic/GrowthTerm.js";
import { asymptoticOrderVariables, createKnownOrder, formatOrder, orderDominates, orderKey } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { composeAsymptoticOrder } from "../src/complex/asymptotic/AsymptoticOrderComposer.js";
import { growsWithInput } from "../src/complex/asymptotic/UniformOrder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { compareAsymptoticGrowth, parseAsymptoticNotation as parse } from "./support/AsymptoticNotation.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

const classifier = new AsymptoticClassifier();
const [n, m, k, i] = ["n", "m", "k", "i"].map(name => C.symbol(name));
const num = value => typeof value === "number" ? C.constant(value) : value;
const pow = (base, exponent) => C.power(num(base), num(exponent));
const log = x => C.logarithm(x, num(2));
const add = (...terms) => C.sum(terms.map(num));
const mul = (...terms) => C.product(terms.map(num));
const min = (...terms) => C.minimum(terms);
const div = (a, b) => C.quotient(num(a), num(b));
const sum = (term, end) => C.summation("i", num(1), end, term);
const classify = expr => classifier.classify(expr, { allowedSymbols: new Set(["n", "m", "k"]) });

function tight(expression, expected) {
    const order = classify(expression);
    assert.equal(formatOrder(order), "O(" + expected + ")");
    assert.equal(order.boundKind, "tight");
    assert.deepEqual(order.conditions, []);
    return order;
}

test("la jerarquía de crecimiento no compara escalas de ejes distintos", () => {
    const family = x => [log(x), x, pow(x, 3), pow(2, x), pow(3, x), C.factorial(x), pow(x, x)];
    const axes = family(n);
    for (const [index, a] of axes.entries()) {
        for (const b of family(m)) {
            const order = classify(add(a, b));
            assert.equal(order.terms.length, 2, formatOrder(order));
            assert.equal(orderKey(order), orderKey(classify(add(b, a))));
            assert.equal(orderDominates(classify(a), classify(b)), false);
            assert.equal(orderDominates(classify(b), classify(a)), false);
        }
        for (const b of axes.slice(0, index)) {
            assert.equal(orderKey(classify(add(a, b))), orderKey(classify(a)));
        }
    }
    tight(add(pow(2, n), m), "2^n + m");
    tight(add(pow(3, n), mul(m, pow(2, n))), "3^n + m 2^n");
    tight(add(mul(m, pow(2, n)), pow(2, n)), "m 2^n");
    assert.equal(classify(add(pow(2, mul(n, m)), C.factorial(k))).terms.length, 2);
});

test("dominio conjunto: no borrar cruces excepto con una cota en todos los ejes", () => {
    tight(add(pow(n, 2), mul(n, m), pow(m, 2)), "n^2 + m^2");
    tight(add(pow(n, 3), mul(n, m, k), pow(k, 3), pow(m, 3)), "n^3 + k^3 + m^3");
    tight(add(pow(n, 2), mul(n, pow(m, 2)), pow(m, 4)), "n^2 + m^4");
    assert.equal(classify(add(pow(n, 2), mul(n, pow(m, 3)), pow(m, 4))).terms.length, 3);
    assert.equal(classify(add(pow(n, 3), mul(n, m, k), pow(m, 3))).terms.length, 3);
    tight(add(mul(n, log(m)), mul(m, log(n))), "m log n + n log m");
});

test("560 ternas de monomios conservan el grado en 25 trayectorias independientes", () => {
    // Con n = t^x, m = t^y, el grado de n^a m^b es ax + by.
    // La verificación no usa la comparación ni las reglas de dominancia.
    const terms = Array.from({ length: 16 }, (_, index) => createGrowthTerm({
        polynomial: { n: index % 4, m: Math.floor(index / 4) }
    }));
    const rates = [1, 2, 3, 4, 5];
    for (const [a, first] of terms.entries()) {
        for (let b = a + 1; b < terms.length; b++) {
            for (const third of terms.slice(b + 1)) {
                const input = [first, terms[b], third];
                const output = createKnownOrder(input).terms;
                for (const x of rates) for (const y of rates) {
                    const degree = list => Math.max(...list.map(({ polynomial: p }) =>
                        (p.n ?? 0) * x + (p.m ?? 0) * y
                    ));
                    assert.equal(degree(output), degree(input));
                }
            }
        }
    }
});

test("mínimos, inversos y cocientes: el recíproco da un certificado independiente", () => {
    const value = tight(min(m, n), "min(n, m)");
    assert.equal(orderKey(value), orderKey(classify(min(n, m))));
    assert.deepEqual(asymptoticOrderVariables(value), ["m", "n"]);
    assert.equal(orderKey(value), orderKey(tight(div(mul(n, m), add(n, m)), "min(n, m)")));
    tight(pow(add(n, m), -1), "min(n^-1, m^-1)");
    assert.equal(growsWithInput(min(n, m)), true);
    assert.equal(growsWithInput(div(n, m)), false);
    assert.equal(growsWithInput(pow(add(n, m), -1)), false);
    for (const [a, b] of [
        ["min(n, m)", "n m / (n + m)"],
        ["n min(m, n)", "min(n^2, m n)"],
        ["min(n^-1, m^-1)", "(m + n)^-1"],
        ["min(n, k, m)", "min(m, min(n, k))"]
    ]) {
        assert.equal(compareAsymptoticGrowth(parse(a), parse(b)).relation, "equivalent", a);
    }
    for (const b of ["n", "m", "min(n, k)", "max(n, m)"]) {
        assert.notEqual(compareAsymptoticGrowth(parse("min(n, m)"), parse(b)).relation, "equivalent");
    }
    const composed = composeAsymptoticOrder(value, { n: classify(pow(m, 2)), m: classify(k) });
    assert.equal(formatOrder(composed), "O(min(k, m^2))");
    assert.deepEqual(asymptoticOrderVariables(composed), ["k", "m"]);
});

test("una suma con varios tamaños se cierra sin exportar el índice del ciclo", () => {
    tight(sum(min(i, m), n), "n min(n, m)");
    tight(sum(div(1, i), mul(n, m)), "log n + log m");
    tight(sum(div(1, i), min(n, m)), "min(log n, log m)");
    tight(sum(log(i), add(n, m)), "n log n + m log m");
    tight(sum(log(i), mul(n, m)), "n m log m + n m log n");
    assert.equal(classify(sum(div(1, i), div(n, m))).known, false);
    const conditional = classify(sum(min(i, add(m, k)), n));
    assert.notEqual(conditional.boundKind, "tight");
    assert.deepEqual(conditional.conditions, []);
});

function analyze(source) {
    return analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
}

function scenarios(result) {
    return Object.values(result.summary.functions.find(f => f.name === "F").scenarios);
}

function exact(source, expected) {
    const result = analyze(source);
    const cases = scenarios(result);
    assert.equal(cases.length, 2);
    for (const item of cases) {
        assert.equal(item.outcome, "exact", source);
        assert.equal(item.notation, "O(" + expected + ")", source);
        assert.deepEqual(item.conditions, []);
    }
    return result;
}

const simple = `F(n, m)
    s = 0
    para i = 1 hasta Minimo(n, m)
        s = s + 1
    retornar s`;
const paired = `F(A[], B[])
    s = 0
    i = 0
    mientras i < Longitud(A) y i < Longitud(B)
        s = s + 1
        i = i + 1
    retornar s`;
const counter = `F(n, m)
    s = 0
    i = 0
    mientras i < n y i < m
        s = s + 1
        i = i + 1
    retornar s`;
const triangular = `F(n, m)
    s = 0
    para i = 1 hasta n
        para j = 1 hasta Minimo(i, m)
            s = s + 1
    retornar s`;

test("misma guarda sobre un contador y dos límites estables en CLRS", () => {
    for (const source of [simple, paired, counter, counter.replace("i < m", "m > i"),
        counter.replace("i + 1", "i + 2")]) {
        assert.equal(exact(source, "min(n, m)").termination, "terminates");
    }
    const lines = presentCostLines(analyze(simple).report);
    // La línea 0 es la que incluye la biblioteca.
    for (const line of [1, 3]) {
        assert.equal(lines.find(item => item.line === line).text, "Θ(min(n, m))");
    }
    exact(counter.replace("F(n, m)", "F(n, m, k)").replace("i < m", "i < m y i < k"), "min(n, k, m)");
    exact(`F(A[], n, B[])
    s = 0
    para i = 1 hasta Longitud(A)
        para j = 1 hasta n
            s = s + 1
    para i = 1 hasta Longitud(B)
        s = s + 1
    retornar s`, "n m + k");
});

test("límites móviles, cancelaciones y datos sin relación no se promueven a Θ", () => {
    // Si i y m suben a la vez, i < m se mantiene y sólo n detiene el ciclo.
    exact(counter.replace("s = s + 1", "m = m + 1"), "n");
    for (const source of [
        counter.replace("s = s + 1", "m = m - 1"),
        paired.replace("s = s + 1", "B[i + 1] = 0"),
        simple.replace("Minimo(n, m)", "n - Minimo(n, m)"),
        simple.replace("Minimo(n, m)", "Maximo(n, m) - n"),
        simple.replace("Minimo(n, m)", "Piso(n / m)")
    ]) {
        for (const item of scenarios(analyze(source))) assert.notEqual(item.outcome, "exact", source);
    }
    const helper = simple.replace("F(", "G(");
    exact(helper + "\n\nF(n, m)\n    retornar G(m, n * n)", "min(n^2, m)");
    exact(helper + "\n\nF(n)\n    retornar G(n, n * n)", "n");
    // De lo que se lee no se sabe nada, pero el mínimo no pasa de n.
    const read = helper + "\n\nF(n)\n    k = NULO\n    leer k\n    retornar G(n, k)";
    for (const item of scenarios(analyze(read))) {
        assert.deepEqual([item.outcome, item.notation, item.conditions], ["upper-bound", "O(n)", []]);
    }
});

test("programas instrumentados: variar cada eje sin imponer tamaños iguales", async () => {
    const series = [
        [simple, "min(n, m)", Math.min],
        [triangular, "n min(n, m)", (x, y) => {
            const a = Math.min(x, y);
            return a * (a + 1) / 2 + (x - a) * a;
        }],
        [`F(n, m)
    s = 0
    para i = 1 hasta n + m
        j = i
        mientras j > 0
            s = s + 1
            j = Piso(j / 2)
    retornar s`, "n log n + m log m", (x, y) => binaryWork(x + y)],
        [`F(n, m)
    s = 0
    para i = 1 hasta n * m
        j = i
        mientras j > 0
            s = s + 1
            j = Piso(j / 2)
    retornar s`, "n m log m + n m log n", (x, y) => binaryWork(x * y)]
    ];
    function binaryWork(size) {
        let work = 0;
        for (let j = 1; j <= size; j++) work += Math.floor(Math.log2(j)) + 1;
        return work;
    }
    for (const [source, order, expected] of series) {
        exact(source, order);
        const compiled = await compileMeasuredFunction(source, "F");
        for (const pair of [[0, 5], [4, 0], [1, 1], [7, 7], [2, 41], [41, 2], [5, 17], [17, 5]]) {
            const result = await compiled.invoke(pair);
            assert.equal(result.status, "returned");
            assert.equal(result.value, expected(...pair), String(pair));
        }
    }
});
