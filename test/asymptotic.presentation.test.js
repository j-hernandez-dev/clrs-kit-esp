import test from "node:test";
import assert from "node:assert/strict";

import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { createUnknownOrder, formatOrder, quasiPolynomialOrder } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { composeAsymptoticOrder } from "../src/complex/asymptotic/AsymptoticOrderComposer.js";
import { orderGrowth } from "../src/complex/report/OrderGrowth.js";
import { orderLatex } from "../src/complex/report/OrderLatex.js";
import { growthCurve, growthShare, timeTicks } from "../frontend/src/report/GrowthCurve.js";
import { evaluateLogGrowth, parseAsymptoticNotation } from "./support/AsymptoticNotation.js";

/** La conclusión de un informe: su fórmula y su curva salen de la estructura del orden. */

const classifier = new AsymptoticClassifier();
const names = ["n", "m", "k", "filas", "columnas_max"];
const [n, m, constant, rows, columns] = names.map(name => Cost.symbol(name));
const num = value => typeof value === "number" ? Cost.constant(value) : value;
const pow = (base, exponent) => Cost.power(num(base), num(exponent));
const mul = (...factors) => Cost.product(factors.map(num));
const add = (...terms) => Cost.sum(terms.map(num));
const sub = (left, right) => Cost.difference(num(left), num(right));
const div = (left, right) => Cost.quotient(num(left), num(right));
const log = argument => Cost.logarithm(argument, num(2));
const classify = expression => classifier.classify(num(expression), { allowedSymbols: new Set(names) });

test("la fórmula de un orden conserva exponentes, mínimos y nombres largos", () => {
    for (const [expression, text, latex] of [
        [1, "1", "1"],
        [mul(n, log(n)), "n log n", "n \\log\\left(n\\right)"],
        [mul(n, pow(log(n), 2)), "n (log n)^2", "n {\\left(\\log\\left(n\\right)\\right)}^{2}"],
        [div(n, log(n)), "n (log n)^-1", "n {\\left(\\log\\left(n\\right)\\right)}^{-1}"],
        [log(log(n)), "log log n", "\\log\\left(\\log\\left(n\\right)\\right)"],
        [pow(2, sub(n, 1)), "2^(n - 1)", "{2}^{n - 1}"],
        [pow(2, div(n, 2)), "2^(n / 2)", "{2}^{\\frac{n}{2}}"],
        [pow(2, mul(-1, n)), "2^(-n)", "{2}^{-n}"],
        [Cost.minimum([n, m]), "min(n, m)", "\\min\\left(n, m\\right)"],
        [mul(rows, columns), "columnas_max filas", "\\mathrm{columnas\\_max} \\cdot \\mathrm{filas}"],
        [pow(n, 1 / 3), "n^(1/3)", "{n}^{1/3}"],
        [Cost.factorial(sub(n, 1)), "(n - 1)!", "\\left(n - 1\\right)!"],
        [mul(m, Cost.factorial(n)), "m n!", "m \\cdot n!"],
        [add(div(n, constant), 1), "n k^-1 + 1", "n {k}^{-1} + 1"],
        [pow(n, n), "n^n", "{n}^{n}"]
    ]) {
        const order = classify(expression);

        assert.equal(formatOrder(order), `O(${text})`);
        assert.equal(orderLatex(order, "Θ"), `\\Theta\\left(${latex}\\right)`, text);
    }

    // También los que sólo aparecen al resolver una recurrencia o al componer una llamada.
    assert.equal(
        orderLatex(quasiPolynomialOrder("n", { logarithmicCoefficient: 0.5, polynomialExponent: 0.5 }), "O"),
        "\\mathcal{O}\\left({n}^{0.5 \\cdot \\log_{2}\\left(n\\right) + 0.5}\\right)"
    );
    const composed = replacement => orderLatex(
        composeAsymptoticOrder(classify(pow(2, n)), new Map([["n", classify(replacement)]])), "Ω"
    );
    assert.equal(composed(m), "\\Omega\\left({2}^{m}\\right)");
    assert.equal(composed(mul(m, constant)), "\\Omega\\left({2}^{k \\cdot m}\\right)");
    assert.equal(
        orderLatex(composeAsymptoticOrder(classify(Cost.factorial(n)), new Map([["n", classify(pow(m, 2))]])), "O"),
        "\\mathcal{O}\\left(\\left({m}^{2}\\right)!\\right)"
    );
    assert.equal(orderLatex(createUnknownOrder("CODIGO", "Motivo."), "O"), "\\text{No determinado}");
    assert.equal(orderLatex(null, null), "\\text{No determinado}");
});

test("la curva de un orden vale lo que el orden, con todas las medidas creciendo a la vez", () => {
    for (const expression of [
        n, mul(n, m), mul(pow(n, 2), m), pow(log(n), 2), mul(log(n), log(m)), add(pow(n, 2), m), mul(m, pow(2, n)),
        pow(2, div(n, 2)), mul(rows, columns), Cost.minimum([n, pow(m, 2)]), mul(pow(n, 2), log(n)), pow(n, 0.5),
        Cost.factorial(n)
    ]) {
        const order = classify(expression);
        const notation = parseAsymptoticNotation(formatOrder(order));
        const { samples } = orderGrowth(order);
        // El contraste usa logaritmos naturales: se compara cuánto crece de un tamaño a otro.
        const growth = size => Math.log(samples[10] / samples[size]);
        const expected = size => evaluateLogGrowth(notation, Object.fromEntries(names.map(name => [name, 10]))) -
            evaluateLogGrowth(notation, Object.fromEntries(names.map(name => [name, size])));

        assert.equal(samples.length, 11);

        for (const size of [2, 5, 8]) {
            assert.ok(Math.abs(growth(size) - expected(size)) < 1e-6, `${formatOrder(order)} en ${size}`);
        }
    }

    const at = (expression, size) => orderGrowth(classify(expression)).samples[size];

    assert.equal(at(mul(n, m), 7), 49);
    assert.equal(at(mul(rows, columns), 3), 9);
    assert.equal(at(pow(log(n), 2), 8), 9);
    assert.equal(at(mul(n, pow(log(n), 2)), 8), 72);
    assert.equal(at(add(log(n), m), 8), 11);
    // Un tramo crece como una medida, y lo que sólo divide queda fijo.
    assert.equal(at(sub(n, m), 4), 4);
    assert.equal(at(pow(2, sub(n, m)), 4), 16);
    assert.equal(at(add(div(n, constant), 1), 6), 7);
    // Un orden que baja se dibuja bajando.
    assert.deepEqual([0, 5, 10].map(size => at(pow(2, sub(5, n)), size)), [32, 1, 1 / 32]);
    assert.equal(orderGrowth(createUnknownOrder("CODIGO", "Motivo.")), null);
    assert.equal(orderGrowth(null), null);
});

test("el color de la curva va del orden más bajo al más alto", () => {
    const rank = expression => orderGrowth(classify(expression)).rank;

    assert.deepEqual(
        [1, log(log(n)), log(n), pow(n, 0.5), n, mul(n, log(n)), pow(n, 2), pow(2, n), Cost.factorial(n)].map(rank),
        [0, 1, 2, 3, 4, 5, 6, 9, 10]
    );
    // Cuenta el grado con todas las medidas, no el de una.
    assert.equal(rank(mul(n, m)), 6);
    assert.equal(rank(mul(n, pow(m, 2))), 7);
    assert.equal(rank(Cost.minimum([n, pow(m, 2)])), 4);
    assert.equal(rank(pow(2, sub(5, n))), 0);
    assert.equal(rank(mul(n, pow(2, mul(-1, n)))), 0);
    assert.equal(growthShare(0), 0);
    assert.equal(growthShare(5), 0.5);
});

test("la gráfica elige marcas redondas y la curva no sale de su área", () => {
    assert.deepEqual(timeTicks([0, 5, 10]), [0, 2, 4, 6, 8, 10]);
    assert.deepEqual(timeTicks([1, 1, 1]).at(-1), 1);
    assert.deepEqual(timeTicks([0, 100]), [0, 20, 40, 60, 80, 100]);
    assert.deepEqual(timeTicks([0, 1023]), [0, 500, 1000, 1500]);

    const area = { left: 10, right: 110, top: 5, bottom: 55 };
    const curve = growthCurve([0, 1, 4, 9, 16], area);

    assert.deepEqual(curve[0], ["M", 10, 55]);
    assert.equal(curve.length, 5);
    assert.deepEqual(curve.at(-1).slice(-2), [110, 55 - 50 * 16 / 20]);

    for (const [, ...values] of growthCurve([0, 0, 0, 1e12, 0], area)) {
        for (let index = 1; index < values.length; index += 2) {
            assert.ok(values[index] >= area.top && values[index] <= area.bottom);
        }
    }
});
