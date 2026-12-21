import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

const iterative = `F(a, b)
    mientras b != 0
        r = a % b
        a = b
        b = r
    retornar a`;
const recursive = `F(a, b)
    si b == 0
        retornar a
    retornar F(b, a % b)`;
const sieve = `F(n)
    P = []
    para i = 0 hasta n
        P[i] = VERDAD
    para i = 2 hasta n
        si P[i]
            j = i * i
            mientras j <= n
                P[j] = FALSO
                j = j + i
    retornar P`;
const permutations = `F(A[], k, n)
    si k == n
        para i = 0 hasta n - 1
            escribir A[i]
    sino
        para i = k hasta n - 1
            t = A[k]
            A[k] = A[i]
            A[i] = t
            F(A, k + 1, n)
            t = A[k]
            A[k] = A[i]
            A[i] = t`;
const positions = `F(k, n)
    si k == n
        escribir k
    sino
        para i = k hasta n - 1
            F(k + 1, n)`;

function analyze(source) {
    const { report, summary } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    return {
        ...summary.functions.at(-1).scenarios,
        analysis: report.statementsCost.at(-1).scenarioAsymptoticAnalysis
    };
}

function tight(source, best, worst = best) {
    const result = analyze(source);
    for (const [scenario, order] of [[result.best, best], [result.worst, worst]]) {
        assert.equal(scenario.notation, "O(" + order + ")", source);
        assert.equal(scenario.outcome, "exact", source);
        assert.deepEqual(scenario.conditions, [], source);
    }
    return result.analysis;
}

test("Euclides: las dos familias de entrada se justifican sobre el divisor libre", () => {
    for (const source of [iterative, recursive]) {
        const analysis = tight(source, "1", source === iterative ? "log b" : "log n");
        assert.match(analysis.witnesses.best.label, /2·b/u);
        assert.match(analysis.witnesses.worst.label, /φ/u);
    }
    tight(iterative.replace("b != 0", "0 < b"), "1", "log b");
    assert.notEqual(analyze(iterative.replace("mientras", "a = 2 * b\n    mientras")).worst.outcome, "exact");
    assert.equal(analyze(iterative.replace("r = a", "a = 0\n        r = a")).worst.notation, "O(?)");
    assert.equal(analyze(recursive.replace("b == 0", "b == 1")).worst.notation, "O(?)");
});

test("Euclides no transfiere un peor caso logarítmico a argumentos ligados", () => {
    for (const source of [iterative, recursive]) {
        for (const dividend of ["k", "2 * k", "1"]) {
            tight(source + "\nG(k)\n    retornar F(" + dividend + ", k)", "1");
        }
    }
});

test("criba: la prueba acepta distintas primeras marcas y banderas invertidas", () => {
    for (const source of [sieve, sieve.replace("i * i", "2 * i"), sieve.replace("i * i", "i ^ 2"),
        sieve.replace("VERDAD", "0").replace("si P[i]", "si P[i] == 0").replace("FALSO", "1")]) {
        const { rules } = tight(source, "n log log n");
        assert.equal(rules.best, "prime-multiples");
        assert.equal(rules.worst, "prime-multiples");
    }
});

test("no se suman sólo primos si cambia el paso, la marca, el orden o la propiedad de la tabla", () => {
    for (const source of [
        sieve.replace("j + i", "j + 1"),
        sieve.replace("i * i", "3 * i"),
        sieve.replace("FALSO", "VERDAD"),
        sieve.replace("2 hasta n", "n bajahasta 2"),
        sieve.replace("para i = 2", "Q = P\n    para i = 2"),
        sieve.replace("P[i] = VERDAD", "si i > 5\n            P[i] = VERDAD")
    ]) {
        assert.notEqual(analyze(source).analysis.rules.worst, "prime-multiples", source);
    }
});

test("árboles completos: profundidad pendiente y coste independiente de cada hoja", () => {
    tight(positions, "(n - k)!");
    tight(positions.replace("k == n", "k >= n"), "(n - k)!");
    tight(permutations, "n · (n - k)!");
    tight(permutations.replace("k hasta n - 1", "0 hasta 1"), "n 2^(n - k)");
    tight(`F(n, a)
    si n == 0
        para j = 1 hasta a
            escribir j
    sino
        para i = 1 hasta n
            F(n - 1, a)`, "a n!");
});

test("se compone la profundidad exacta, no una equivalencia asintótica dentro del factorial", () => {
    const caller = permutations + "\nG(A[], m)\n    F(A, 0, m)";
    assert.equal(analyze(caller).worst.notation, "O(m m!)");
    assert.equal(analyze(caller.replace("0, m)", "0, m + 1)")).worst.notation, "O(?)");
});

test("una poda, un salto de nivel o una escritura del límite invalidan el conteo completo", () => {
    for (const source of [
        positions.replace("F(k +", "si i == k\n                F(k +"),
        positions.replace("F(k +", "F(i +"),
        positions.replace("F(k +", "n = n - 1\n            F(k +"),
        permutations.replace("escribir A[i]", "n = n - 1")
    ]) {
        const { analysis, worst } = analyze(source);
        assert.notEqual(analysis.rules.worst, "recurrence:enumeration-tree", source);
        assert.notEqual(worst.outcome, "exact", source);
    }
});

async function run(fn, args) {
    const result = await fn.invoke(args);
    assert.equal(result.status, "returned");
    return result;
}

test("CLRS compilado: testigos de divisibilidad y de cocientes unitarios", async () => {
    const phi = (1 + Math.sqrt(5)) / 2;
    for (const source of [iterative, recursive]) {
        const fn = await compileMeasuredFunction(source, "F");
        const short = (await run(fn, [20, 10])).steps;
        for (const b of [89, 512, 997, 4096]) {
            const cheap = await run(fn, [2 * b, b]);
            const costly = await run(fn, [b + Math.floor(b / phi), b]);
            assert.equal(cheap.steps, short);
            assert.equal(cheap.value, b);
            assert.ok(costly.steps > 2 * short);
        }
    }
});

test("CLRS compilado: conteos de marcas (incluidas las repetidas) y hojas visitadas", async () => {
    const countMarks = await compileMeasuredFunction(sieve
        .replace("P = []", "P = []\n    total = 0")
        .replace("j = j + i", "total = total + 1\n                j = j + i")
        .replace("retornar P", "retornar total"), "F");
    for (const n of [4, 12, 30, 100]) {
        let expected = 0;
        for (const p of [2, 3, 5, 7]) {
            if (p * p <= n) expected += Math.floor(n / p) - p + 1;
        }
        assert.equal((await run(countMarks, [n])).value, expected);
    }
    const countLeaves = await compileMeasuredFunction(permutations
        .replace("escribir A[i]", "escribir A[i]\n        A[n] = A[n] + 1") +
        "\n    retornar A[n]", "F");
    for (const [k, leaves] of [[0, 120], [1, 24], [3, 2], [5, 1]]) {
        assert.equal((await run(countLeaves, [[1, 2, 3, 4, 5, 0], k, 5])).value, leaves);
    }
});
