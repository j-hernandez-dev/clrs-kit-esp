import test from "node:test";
import assert from "node:assert/strict";

import {
    addAffine,
    affineForm,
    affineKey,
    constantAffine,
    isConstant,
    scaleAffine,
    substituteAffine,
    subtractAffine,
    symbolAffine
} from "../src/complex/algebra/AffineForm.js";
import { costExpressionKey, sharingExpressions } from "../src/complex/algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { calledNames, mapCostParts, someCostPart } from "../src/complex/algebra/CostExpressionParts.js";
import { substituteCostExpression } from "../src/complex/algebra/CostExpressionSubstitution.js";
import { expressionSymbols } from "../src/complex/algebra/CostExpressionSymbols.js";
import { nameTable } from "../src/complex/algebra/NameTable.js";
import { getRecurrenceCallMetadata, withRecurrenceCallMetadata } from "../src/complex/algebra/RecurrenceCallMetadata.js";
import { rememberClassification } from "../src/complex/asymptotic/ClassificationMemory.js";

const n = Cost.symbol("n");
const i = Cost.symbol("i");
const one = Cost.constant(1);

test("dos expresiones iguales son la misma, y las distintas no se confunden", () => {
    const build = () => Cost.sum([Cost.product([Cost.constant(2), n]), Cost.logarithm(n, Cost.constant(2)), one]);

    assert.equal(build(), build());

    // Mismos trozos de texto o los mismos hijos en otra estructura.
    for (const [left, right] of [
        [Cost.symbol("ab"), Cost.raw("ab")],
        [Cost.call("ab", []), Cost.call("a", [Cost.symbol("b")])],
        [Cost.sum([n, i]), Cost.sum([i, n])],
        [Cost.sum([Cost.sum([n, i]), one]), Cost.sum([n, Cost.sum([i, one])])],
        [Cost.logarithm(n), Cost.logarithm(n, one)],
        [Cost.constant(0), Cost.constant(-0)],
        [Cost.unknown(), Cost.unknown("null")],
        [Cost.summation("i", one, n, i), Cost.summation("j", one, n, i)]
    ]) {
        assert.notEqual(left, right, costExpressionKey(right));
    }

    // Olvidarlas al terminar un análisis, aunque falle, sólo deja de compartirlas.
    const before = sharingExpressions(build);

    assert.throws(() => sharingExpressions(() => {
        build();
        throw new RangeError();
    }), RangeError);
    assert.notEqual(build(), before);
    assert.equal(costExpressionKey(build()), costExpressionKey(before));
    assert.equal(costExpressionKey(before), JSON.stringify(before));
});

test("lo que se sabe de una llamada la distingue de otra igual y sobrevive a los cambios", () => {
    const site = Object.freeze({ measure: "n" });
    const plain = Cost.call("TF", [n]);
    const located = withRecurrenceCallMetadata(plain, site);

    assert.equal(withRecurrenceCallMetadata(plain, null), plain);
    assert.notEqual(located, plain);
    assert.equal(withRecurrenceCallMetadata(Cost.call("TF", [n]), site), located);
    assert.equal(getRecurrenceCallMetadata(plain), null);

    const moved = mapCostParts(Cost.sum([located, one]), part =>
        mapCostParts(part, item => item === n ? i : item)
    );

    assert.equal(moved.terms[0].args[0], i);
    assert.equal(getRecurrenceCallMetadata(moved.terms[0]), site);
});

test("recorrer y transformar las partes de una expresión", () => {
    const cost = Cost.sum([Cost.call("TF", [Cost.call("Longitud", [Cost.symbol("A")])]), Cost.power(n, one)]);

    assert.equal(mapCostParts(cost, part => part), cost);
    assert.deepEqual([...calledNames(cost)], ["TF", "Longitud"]);
    assert.equal(someCostPart(cost, part => part === n), true);
    assert.equal(someCostPart(cost, part => part === i), false);
});

test("el índice de una sumatoria sólo liga su sumando", () => {
    // Σ_{i=i}^{n} i: el límite usa la i de fuera, aunque sea el mismo objeto que el sumando.
    const sum = Cost.summation("i", i, n, i);

    assert.deepEqual([...expressionSymbols(sum)], ["i", "n"]);
    assert.deepEqual([...expressionSymbols(Cost.summation("i", one, n, i))], ["n"]);

    const replaced = substituteCostExpression(sum, new Map([["i", Cost.symbol("k")]]), { canonical: false });

    assert.equal(replaced, Cost.summation("i", Cost.symbol("k"), n, i));
    // Sin el nombre sustituido, la expresión es la misma.
    assert.equal(substituteCostExpression(sum, new Map([["x", n]]), { canonical: false }), sum);
});

test("las formas afines cancelan sus términos y no cambian sus operandos", () => {
    const left = affineForm({ i: 2, j: -1 }, 3);
    const right = affineForm({ j: -1, k: 4 }, 1);

    assert.equal(affineKey(addAffine(left, right)), affineKey(affineForm({ i: 2, j: -2, k: 4 }, 4)));
    assert.equal(affineKey(subtractAffine(left, right)), affineKey(affineForm({ i: 2, k: -4 }, 2)));
    assert.equal(affineKey(scaleAffine(left, -2)), affineKey(affineForm({ i: -4, j: 2 }, -6)));
    assert.equal(isConstant(subtractAffine(left, left)), true);
    assert.equal(affineKey(left), affineKey(affineForm({ j: -1, i: 2 }, 3)));

    // i = j + 1, j = k: la sustitución es simultánea.
    const definitions = new Map([["i", affineForm({ j: 1 }, 1)], ["j", symbolAffine("k")]]);

    assert.equal(affineKey(substituteAffine(left, definitions)), affineKey(affineForm({ j: 2, k: -1 }, 5)));
    assert.equal(isConstant(substituteAffine(
        affineForm({ i: 1, j: -1 }), new Map([["i", symbolAffine("j")]])
    )), true);
});

test("un nombre del programa no encuentra nada heredado en una tabla de nombres", () => {
    for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
        assert.equal(nameTable()[name], undefined, name);
        assert.equal(name in nameTable(), false, name);

        const difference = subtractAffine(symbolAffine(name), constantAffine(1));

        assert.deepEqual(Object.keys(difference.coefficients), [name]);
        assert.equal(affineKey(difference), `1*${name}+-1`);
        assert.equal(isConstant(subtractAffine(difference, difference)), true, name);
    }
});

test("la clasificación de una expresión se recuerda en su contexto, salvo que llame a funciones", () => {
    let computed = 0;
    const classify = rememberClassification((expression, context) => {
        computed += 1;

        return `${context.name}:${costExpressionKey(expression)}`;
    });
    const times = action => {
        const before = computed;

        action();

        return computed - before;
    };
    const [best, worst] = [{ name: "best" }, { name: "worst" }];
    const square = Cost.product([n, n]);
    const call = Cost.sum([one, Cost.call("TF", [n])]);

    assert.equal(times(() => [classify(square, best), classify(Cost.product([n, n]), best)]), 1);
    assert.equal(classify(square, worst), `worst:${costExpressionKey(square)}`);
    assert.equal(times(() => [classify(call, best), classify(call, best)]), 2);
});
