import test from "node:test";
import assert from "node:assert/strict";
import { CostExpressionFactory as C } from "../src/complex/algebra/CostExpressionFactory.js";
import { simplifyCostExpression as simplify } from "../src/complex/algebra/CostExpressionSimplifier.js";
import { substituteCostExpression as substitute } from "../src/complex/algebra/CostExpressionSubstitution.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { formatOrder } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { closedFormSummation, freeSymbols, summationGrowth } from "../src/complex/asymptotic/SummationClosedForm.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

const num = x => C.constant(x);
const n = C.symbol("n");
const i = C.symbol("i");
const m = C.symbol("m");
const power = (x, k) => C.power(x, num(k));
const log = x => C.logarithm(x, num(2));
const sum = (term, start = 1, end = n, step = 1) => C.summation("i", num(start), end, term, step);
const classifier = new AsymptoticClassifier();

function order(expression) {
    const value = classifier.classify(expression, { allowedSymbols: new Set(["m", "n"]) });
    return formatOrder(value) + " " + value.boundKind;
}

// Evaluación directa del árbol, sin simplificar ni usar el clasificador.
function evaluate(e, vars) {
    const at = child => evaluate(child, vars);
    switch (e.kind) {
        case "constant": return e.value;
        case "symbol": return vars[e.name];
        case "sum": return e.terms.reduce((v, t) => v + at(t), 0);
        case "product": return e.factors.reduce((v, t) => v * at(t), 1);
        case "difference": return at(e.left) - at(e.right);
        case "quotient": return at(e.numerator) / at(e.denominator);
        case "power": return at(e.base) ** at(e.exponent);
        case "maximum": return Math.max(...e.expressions.map(at));
        case "call":
            assert.equal(e.name, "floor");
            return Math.floor(at(e.args[0]));
        case "summation": {
            let total = 0;
            for (let j = at(e.lower); j <= at(e.upper); j += e.step) {
                total += evaluate(e.term, { ...vars, [e.index]: j });
            }
            return total;
        }
        default: assert.fail(e.kind);
    }
}

test("cierres polinómicos: 84 rangos y grados, incluidos pasos y extremos vacíos", () => {
    for (let degree = 0; degree <= 6; degree++) {
        for (const lower of [-3, 0, 1, 4]) {
            for (const step of [1, 2, 5]) {
                const original = sum(power(i, degree), lower, n, step);
                const closed = simplify(original);
                assert.notEqual(closed.kind, "summation");
                assert.equal(freeSymbols(closed).has("i"), false);
                for (const size of [-4, 0, 1, 4, 6, 9, 12]) {
                    const vars = { n: size };
                    const error = evaluate(closed, vars) - evaluate(original, vars);
                    assert.ok(Math.abs(error) < 1e-7, [degree, lower, step, size, error].join(", "));
                }
            }
        }
    }
});

test("Faulhaber concuerda con la suma directa y respeta signos y redondeos", () => {
    for (let degree = 0; degree <= 6; degree++) {
        const original = sum(power(i, degree), 1);
        const closed = closedFormSummation(original);
        assert.ok(closed);
        for (const size of [1, 2, 4, 12]) {
            const vars = { n: size };
            assert.ok(Math.abs(evaluate(closed, vars) - evaluate(original, vars)) < 1e-7);
        }
    }
    const clipped = C.maximum([num(0), i]);
    assert.equal(simplify(sum(clipped, -3, num(2))).value, 3);
    const scaled = C.difference(C.product([num(2), C.maximum([num(0), n])]), num(1));
    assert.equal(evaluate(simplify(scaled), { n: 9 }), 17);
    assert.equal(closedFormSummation(sum(C.call("PISO", [C.quotient(i, num(2))]))), null);
    assert.equal(closedFormSummation(sum(i, 1, C.quotient(n, num(2)))), null);
    assert.equal(closedFormSummation(C.summation("i", m, n, i)), null);
    assert.equal(simplify(sum(power(i, 7))).kind, "summation");
    assert.equal(evaluate(simplify(sum(i, 1, C.quotient(n, num(2)))), { n: 7 }), 6);
});

test("un orden por residuos exige el mismo grado en todas las clases", () => {
    const floorDiv = divisor => C.call("PISO", [C.quotient(n, num(divisor))]);
    for (const divisor of [2, 3, 4, 8]) {
        const triangular = sum(i, 1, floorDiv(divisor));
        assert.equal(closedFormSummation(triangular), null);
        assert.equal(summationGrowth(triangular).exponent.value, 2);
        assert.equal(order(triangular), "O(n^2) tight");
    }
    // Pares: Θ(n). Impares: Θ(n²). Un solo residuo no basta como prueba.
    const half = floorDiv(2);
    const parity = C.difference(n, C.product([num(2), half]));
    const mixed = sum(C.sum([num(1), C.product([i, parity])]), 1, half);
    assert.equal(summationGrowth(mixed), null);
    assert.doesNotMatch(order(mixed), / tight$/u);
});

test("sustitución simultánea sin capturar índices en el cuerpo ni los límites", () => {
    const x = C.symbol("x");
    const nested = C.summation("i'", i, x, C.sum([i, x, C.symbol("i'")]));
    const original = C.summation("i", num(1), x, nested);
    const replaced = substitute(original, new Map([["x", i]]), { canonical: false });
    assert.notEqual(replaced.index, "i");
    assert.notEqual(replaced.index, "i'");
    assert.deepEqual([...freeSymbols(replaced)], ["i"]);
    for (const size of [0, 3, 7]) {
        assert.equal(evaluate(replaced, { i: size }), evaluate(original, { x: size }));
    }
});

test("las geométricas conservan la escala del exponente y los pesos", () => {
    const exp = C.power(num(2), i);
    assert.equal(order(sum(exp, 1, C.product([num(2), n]))), "O(2^(2n)) tight");
    assert.equal(order(sum(C.product([i, exp]), 1, n, 3)), "O(n 2^n) tight");
    assert.equal(order(sum(C.product([power(i, 3), C.power(num(0.5), i)]))), "O(1) tight");
    assert.equal(order(sum(exp, 0, log(n))), "O(n) tight");
    assert.equal(order(sum(C.power(num(4), i), 0, C.call("PISO", [log(n)]))), "O(n^2) tight");
    assert.equal(order(sum(exp, 0, power(n, 2))), "O(2^(n^2)) tight");
});

test("el umbral armónico distingue divergencia, convergencia y singularidades", () => {
    const inverse = exponent => C.quotient(num(1), C.product([i, power(log(i), exponent)]));
    assert.equal(order(sum(inverse(1), 2)), "O(log log n) tight");
    assert.equal(order(sum(inverse(2), 2)), "O(1) tight");
    assert.equal(order(sum(inverse(1), 1)), "O(?) unknown");
    assert.equal(order(sum(C.quotient(num(1), log(i)), 2)), "O(n (log n)^-1) tight");
    assert.equal(order(sum(C.quotient(num(1), i), 1, log(n))), "O(log log n) tight");
    assert.equal(order(sum(C.quotient(num(1), i), 1, n, 3)), "O(log n) tight");
});

test("los cocientes deben cubrir sólo el rango positivo y usar la misma medida", () => {
    const term = log(C.quotient(n, C.sum([i, num(1)])));
    assert.equal(order(sum(term, 0, C.difference(n, num(1)))), "O(n) tight");
    assert.equal(order(sum(term, 0)), "O(n log n) upper");
    assert.notEqual(order(sum(log(C.quotient(m, i)))), "O(n) tight");
    assert.notEqual(order(sum(log(C.quotient(n, i)), 0)), "O(n) tight");
    assert.notEqual(order(sum(C.product([term, term]), 0, n)), "O(n) tight");
});

const examples = [
    {
        source: `F(n)
    s = 0
    para i = 1 hasta n
        j = i
        mientras j < n
            s = s + 1
            j = j * 2
    retornar s`,
        expected: "O(n)",
        work: (n, i) => Math.ceil(Math.log2(n / i))
    },
    {
        source: `F(n)
    s = 0
    para i = 1 hasta n
        para j = 1 hasta PISO(n / i)
            s = s + 1
    retornar s`,
        expected: "O(n log n)",
        work: (n, i) => Math.floor(n / i)
    },
    {
        source: `F(n)
    s = 0
    para i = 1 hasta n
        para j = 1 hasta i ^ 3
            s = s + 1
    retornar s`,
        expected: "O(n^4)",
        work: (n, i) => i ** 3
    }
];

test("desde CLRS hasta ambos escenarios y la ejecución instrumentada", async () => {
    for (const { source, expected, work } of examples) {
        const { summary, termination } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
        assert.equal(termination, "terminates");
        for (const scenario of Object.values(summary.functions[0].scenarios)) {
            assert.equal(scenario.notation, expected, source);
            assert.equal(scenario.outcome, "exact");
            assert.deepEqual(scenario.conditions, []);
        }
        const compiled = await compileMeasuredFunction(source, "F");
        for (const size of [0, 1, 2, 5, 9, 16]) {
            const result = await compiled.invoke([size]);
            assert.equal(result.status, "returned");
            let total = 0;
            for (let j = 1; j <= size; j++) total += work(size, j);
            assert.equal(result.value, total);
        }
    }
});
