import test from "node:test";
import assert from "node:assert/strict";

import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { directionOf } from "../src/complex/algebra/CostMonotonicity.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { formatOrder } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { parameterMovements, tollOfAllLevels } from "../src/complex/recurrence/LevelToll.js";
import { FactContext } from "../src/complex/scenario/FactContext.js";
import { growingMeasures } from "../src/complex/scenario/LowerBounds.js";

const [n, m] = ["n", "m"].map(Cost.symbol);
const number = Cost.constant;
const loop = (from, to) => Cost.maximum([number(0), Cost.sum([Cost.difference(to, from), number(1)])]);

test("un costo cambia en un solo sentido con un parámetro, o no se sabe", () => {
    const direction = expression => directionOf(expression, {
        directionAt: node => node.kind === "symbol" ? Number(node.name === "m") : undefined,
        isNonNegative: node => node.kind !== "difference"
    });

    for (const [expected, expression] of [
        [0, Cost.product([n, number(3)])],
        [1, loop(number(1), m)],
        [-1, loop(m, number(10))],
        [1, Cost.product([n, m, Cost.sum([m, number(1)])])],
        [-1, Cost.product([number(-2), m])],
        [-1, Cost.quotient(n, m)],
        [1, Cost.logarithm(Cost.power(m, number(2)), number(2))],
        [1, Cost.summation("i", number(1), m, Cost.symbol("i"))],
        [1, Cost.call("Piso", [Cost.quotient(m, number(2))])],
        // Sube y baja: el máximo está en medio.
        [null, Cost.product([m, loop(m, number(10))])],
        [null, Cost.sum([m, loop(m, n)])],
        [null, Cost.call("OTRA", [m])]
    ]) {
        assert.equal(direction(expression), expected, JSON.stringify(expression));
    }
});

const recursion = (...calls) => parameterMovements([{
    name: "F",
    parameters: ["n", "m"],
    measure: { kind: "parameter", parameter: "n" },
    calls: calls.map(argument => ({ callee: "F", args: [Cost.difference(n, number(1)), argument] }))
}]).get("F");

test("un parámetro se mueve según lo que recibe el nivel siguiente", () => {
    const moves = (...calls) => {
        const { low = false, negative = false, high = false } = recursion(...calls).get("m") ?? {};

        return [low && "baja", negative && "pasa de cero", high && "sube"].filter(Boolean).join(", ");
    };

    assert.equal(moves(m), "");
    assert.equal(moves(number(0)), "baja");
    assert.equal(moves(Cost.call("Piso", [Cost.quotient(m, number(2))])), "baja");
    assert.equal(moves(Cost.difference(m, number(1))), "baja, pasa de cero");
    assert.equal(moves(Cost.sum([m, number(1)])), "sube");
    assert.equal(moves(n), "baja, sube");
    // Con dos llamadas cuenta la peor.
    assert.equal(moves(m, number(0)), "baja");
    // La medida disminuye, pero su caso base la detiene.
    assert.deepEqual(recursion(m).get("n"), { low: true, negative: false, high: false });
});

test("lo que se mueve en una función se mueve en las que lo reciben", () => {
    const movements = parameterMovements([
        {
            name: "F", parameters: ["n", "m"], measure: { parameter: "n" },
            calls: [{ callee: "G", args: [n, Cost.difference(m, number(1))] }]
        },
        { name: "G", parameters: ["n", "m"], measure: { parameter: "n" }, calls: [{ callee: "F", args: [n, m] }] }
    ]);

    assert.equal(movements.get("F").get("m").negative, true);
    assert.equal(movements.get("G").get("m").negative, true);
});

test("el trabajo de todos los niveles se toma en el extremo que más cuesta", () => {
    const classifier = new AsymptoticClassifier();
    const total = (toll, argument) => {
        const { order, above } = tollOfAllLevels(toll, recursion(argument), {
            classify: expression => classifier.classify(expression),
            parametersBehind: name => [name],
            measured: ["n"]
        });

        return order.known ? `${above ? "≤" : "="} ${formatOrder(order)}` : "?";
    };
    const k = Cost.symbol("k");
    const upTo = Cost.product([k, loop(number(1), m)]);
    const downFrom = Cost.product([k, loop(m, number(10))]);

    assert.equal(total(upTo, m), "= O(k m)");
    assert.equal(total(upTo, Cost.difference(m, number(1))), "≤ O(k m)");
    assert.equal(total(upTo, Cost.sum([m, number(1)])), "?");
    // De `m` a 10 no hay vueltas si `m` es grande, pero sí si el nivel recibe 0.
    assert.equal(total(downFrom, m), "= O(1)");
    assert.equal(total(downFrom, number(0)), "≤ O(k)");
    assert.equal(total(downFrom, Cost.difference(m, number(1))), "?");
});

test("sólo se anota la medida si la comparación no vale desde cero", () => {
    const decide = (operator, coefficient, constant) => {
        const measures = growingMeasures(name => name === "k");
        const truth = FactContext.empty(measures).decide(operator, { coefficients: { k: coefficient }, constant });

        return [truth, [...measures.decided]];
    };

    assert.deepEqual(decide(">", 1, -5), [true, ["k"]]);
    assert.deepEqual(decide("==", 2, -6), [false, ["k"]]);
    assert.deepEqual(decide(">=", 1, 0), [true, []]);
    assert.deepEqual(decide("!=", 1, 1), [true, []]);

    const measures = growingMeasures(() => true);

    FactContext.empty(measures).decideRegion(">", { coefficients: { k: 1 }, constant: -5 });
    assert.equal(measures.decided.size, 0);
});
