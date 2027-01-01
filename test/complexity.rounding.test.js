import assert from "node:assert/strict";
import test from "node:test";
import { integerStep, reachesBase } from "../src/complex/recurrence/IntegerDescent.js";
import { roundedConstant, roundingOf } from "../src/standard-library/Rounding.js";
import { withoutNoise } from "../src/complex/algebra/ExactNumber.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

/**
 * Redondear decide si un ciclo o una recursión terminan: `Piso(n / 2)` llega a 0 y `Techo(n / 2)` se queda en 1. El analizador no
 * puede dar una cota a lo que no acaba.
 */

const ROUNDINGS = ["Piso", "Techo", "Truncar", "Redondear"];

function analyze(source) {
    const { summary, termination } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const { scenarios } = summary.functions.find(fn => fn.name === "F");

    return { ...scenarios, termination };
}

function exact(source, order) {
    const { best, worst, termination } = analyze(source);

    assert.equal(termination, "terminates", source);
    for (const claim of [best, worst]) {
        assert.deepEqual([claim.outcome, claim.notation], ["exact", `O(${order})`], source);
    }
}

function unproven(source) {
    const { worst, termination } = analyze(source);

    assert.equal(worst.notation, "O(?)", source);
    assert.notEqual(termination, "terminates", source);
}

const loop = (guard, update) => `F(n)\n    i = n\n    mientras ${guard}\n        i = ${update}`;
const recursion = (base, argument) => `F(n)\n    si ${base}\n        retornar 1\n    retornar F(${argument})`;

test("cada redondeo queda entre sus límites y conserva los enteros", () => {
    for (const name of ROUNDINGS) {
        const { round, low, high } = roundingOf(name);

        for (let value = -6; value <= 6; value += 0.125) {
            assert.ok(Number.isInteger(round(value)) && value + low <= round(value) && round(value) <= value + high, `${name} ${value}`);
        }
        assert.ok(Object.is(round(-0), 0));
    }
    assert.equal(roundingOf("Absoluto"), null);
    assert.equal(roundingOf("Desconocida"), null);
});

test("sumar un entero y una constante sólo redondea la constante", () => {
    const amounts = ["Piso", "Techo", "Redondear", "Truncar"].map(name => roundedConstant(roundingOf(name), -0.5));

    // Quitar los decimales depende de si el total es negativo.
    assert.deepEqual(amounts, [-1, 0, 0, null]);
    assert.ok(ROUNDINGS.every(name => roundedConstant(roundingOf(name), -2) === -2));
});

test("quitar el ruido de un número conserva las fracciones", () => {
    for (const [value, expected] of [[0.1 + 0.2, 0.3], [1 / 3, 1 / 3], [1 / 6 - 7 / 6, -1], [7 / 6, 7 / 6], [0.001, 0.001], [Math.SQRT2, 1.41421356237]]) {
        assert.equal(withoutNoise(value), expected);
    }
    assert.ok(Number.isNaN(withoutNoise(Number.NaN)));
});

test("dividir con cualquier redondeo cuesta un logaritmo si la guarda excluye los valores en que se detiene", () => {
    for (const name of ROUNDINGS) {
        exact(loop("i > 1", `${name}(i / 2)`), "log n");
        exact(recursion("n <= 1", `${name}(n / 2)`), "log n");
        exact(`F(n)\n    si n <= 1\n        retornar 1\n    retornar F(${name}(n / 2)) + F(${name}(n / 2))`, "n");
        exact(`F(n)\n    para i = 1 hasta ${name}(n / 2)\n        escribir i`, "n");
        exact(`F(n)\n    para i = 1 hasta n\n        para j = 1 hasta ${name}(n / i)\n            escribir j`, "n log n");
    }
});

test("un valor que vuelve a sí mismo antes del caso base no termina", () => {
    // Techo(1 / 2) es 1. Piso y Truncar llegan a 0.
    for (const name of ["Techo", "Redondear"]) {
        unproven(loop("i > 0", `${name}(i / 2)`));
        for (const base of ["n < 1", "n <= 0", "n == 0"]) { unproven(recursion(base, `${name}(n / 2)`)); }
        exact(recursion("n == 1", `${name}(n / 2)`), "log n");
    }
    const { report } = analyzeCoverageCase({ source: recursion("n <= 0", "Techo(n / 2)"), functionName: "F" });

    assert.match(JSON.stringify(report.statementsCost.at(-1).recurrenceScenarioProfile), /puede volver a llamarse con el mismo valor/u);
    for (const name of ["Piso", "Truncar"]) {
        exact(loop("i > 0", `${name}(i / 2)`), "log n");
        exact(recursion("n == 0", `${name}(n / 2)`), "log n");
    }

    // Techo(2 · 2 / 3) es 2: la base tiene que incluirlo.
    unproven(recursion("n <= 1", "Techo(2 * n / 3)"));
    exact(recursion("n <= 2", "Techo(2 * n / 3)"), "log n");
    unproven(loop("i > 1", "Techo(2 * i / 3)"));
    exact(loop("i > 2", "Techo(2 * i / 3)"), "log n");

    // Piso(2 / 2) + 1 también es 2, y Piso((1 + 1) / 2), 1.
    unproven(recursion("n <= 1", "Piso(n / 2) + 1"));
    exact(recursion("n <= 2", "Piso(n / 2) + 1"), "log n");
    unproven(recursion("n < 1", "Piso((n + 1) / 2)"));
    unproven(recursion("n <= 0", "n - Piso(n / 2)"));
    exact(recursion("n <= 1", "n - Piso(n / 2)"), "log n");

    // Un tercio de 3 es 1, y no 0.999999999999.
    unproven(recursion("n <= 2", "Redondear(n / 3 - 0.5) + 2"));
    unproven(recursion("n <= 0", "Piso((n - 1) / 6 - 1) + 2"));
});

test("restar menos de una unidad y redondear puede no cambiar nada", () => {
    exact(loop("i > 0", "Piso(i - 0.5)"), "n");
    exact(recursion("n == 0", "Piso(n - 0.5)"), "n");
    for (const name of ["Techo", "Redondear"]) {
        unproven(loop("i > 0", `${name}(i - 0.5)`));
        unproven(recursion("n <= 1", `${name}(n - 0.5)`));
    }
    unproven("F(n)\n    i = 1\n    mientras i < n\n        i = Piso(i + 0.5)");
    exact("F(n)\n    i = 1\n    mientras i < n\n        i = Techo(i + 0.5)", "n");
});

test("una raíz se acerca a 1, y Techo la detiene en 2", () => {
    for (const name of ["Piso", "Truncar", "Redondear"]) {
        exact(recursion("n <= 1", `${name}(RaizCuadrada(n))`), "log log n");
        unproven(recursion("n <= 0", `${name}(RaizCuadrada(n))`));
    }
    unproven(recursion("n <= 1", "Techo(RaizCuadrada(n))"));
    exact(recursion("n <= 2", "Techo(RaizCuadrada(n))"), "log log n");
    unproven(recursion("n < 1", "RaizCuadrada(n)"));
});

test("el punto medio de un intervalo puede redondearse en los dos sentidos si no se repite", () => {
    const search = name => `F(A[], x)
    a = 0
    b = Longitud(A) - 1
    mientras a <= b
        m = ${name}((a + b) / 2)
        si A[m] == x
            retornar m
        si A[m] < x
            a = m + 1
        sino
            b = m - 1
    retornar -1`;
    const merge = (name, left, right) => `F(a, b)
    si a >= b
        retornar 1
    m = ${name}((a + b) / 2)
    F(a, ${left})
    F(${right}, b)
    para i = a hasta b
        escribir i`;

    for (const name of ROUNDINGS) {
        const { best, worst } = analyze(search(name));

        assert.deepEqual([best.notation, worst.notation, worst.outcome], ["O(1)", "O(log n)", "exact"], name);
    }
    exact(merge("Piso", "m", "m + 1"), "n log n");
    exact(merge("Techo", "m - 1", "m"), "n log n");
    // Con dos elementos, el primer tramo vuelve a ser el intervalo entero.
    unproven(merge("Techo", "m", "m + 1"));
    unproven(merge("Piso", "m - 1", "m"));
    // Lo mismo si empieza por debajo de cero: Truncar(-5 / 2) es -2.
    unproven(merge("Truncar", "m", "m + 1"));
});

test("en una recursión mutua se siguen los valores de las dos funciones", () => {
    const mutual = (base, first, second) => `F(n)\n    si ${base}\n        retornar 1\n    retornar G(${first})\n\nG(n)\n    si ${base}\n        retornar 1\n    retornar F(${second})`;

    exact(mutual("n <= 1", "Techo(n / 2)", "n - 1"), "log n");
    exact(mutual("n <= 1", "Piso(n / 2)", "Techo(n / 3)"), "log n");
    unproven(mutual("n <= 0", "Techo(n / 2)", "n"));
    unproven(mutual("n <= 1", "Techo(4 * n / 5) + 1", "n - 1"));
});

test("una llamada que no se puede calcular o da decimales no demuestra nada", () => {
    const measure = { kind: "parameter", parameter: "n" };
    const check = (argument, transition) => reachesBase({
        calls: [{ from: "", to: "", transition: { ...transition, steps: [integerStep({ from: measure, to: measure, parameters: ["n"], args: [argument] })] } }],
        isStopped: (_, size) => size <= 1
    });
    const half = { kind: "division", ratio: 0.5, offset: 0 };
    const quotient = Cost.quotient(Cost.symbol("n"), Cost.constant(2));

    assert.equal(check(Cost.call("Techo", [quotient]), half), true);
    assert.equal(check(Cost.sum([Cost.call("Techo", [quotient]), Cost.constant(0.5)]), { ...half, offset: 0.5 }), false);
    assert.equal(check(Cost.call("Techo", [Cost.product([quotient, Cost.symbol("k")])]), half), false);
    assert.equal(check(Cost.call("Techo", [quotient]), { kind: "bounded" }), false);
    assert.equal(integerStep({ from: { kind: "length" }, to: { kind: "length" }, parameters: ["n"], args: [quotient] }), null);
});

test("lo que se demuestra termina al ejecutarse, y no se demuestra lo que no termina", async () => {
    const updates = value => ROUNDINGS.flatMap(name => [
        `${name}(${value} / 2)`, `${name}(2 * ${value} / 3)`, `${name}(${value} / 2) + 1`, `${name}((${value} + 1) / 2)`,
        `${name}(${value} - 0.5)`, `${name}(${value} * 0.9)`, `${value} - ${name}(${value} / 3)`, `${name}(RaizCuadrada(${value}))`
    ]);
    const programs = [
        ...updates("i").flatMap(update => ["i > 0", "i > 2"].map(guard => loop(guard, update))),
        ...updates("n").flatMap(argument => ["n <= 0", "n <= 1", "n <= 2", "n == 1"].map(base => recursion(base, argument)))
    ];
    let proven = 0;
    let endless = 0;

    for (const source of programs) {
        const claimsToEnd = analyze(source).termination === "terminates";
        const { invoke } = await compileMeasuredFunction(source, "F", { maxDepth: 400 });
        const runs = await Promise.all([8, 9, 13, 40].map(size => invoke([size], { budget: 5000 })));
        const ends = runs.every(({ status }) => status === "returned");

        assert.ok(ends || !claimsToEnd, source);
        proven += Number(claimsToEnd);
        endless += Number(!ends);
    }

    // El contraste sirve de algo: hay muchos de las dos clases.
    assert.ok(proven > 60 && endless > 40, `${proven} demostrados, ${endless} sin fin`);
});
