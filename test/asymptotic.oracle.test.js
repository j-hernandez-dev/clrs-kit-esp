import assert from "node:assert/strict";
import test from "node:test";
import {
    compareAsymptoticGrowth,
    parseAsymptoticNotation as parse
} from "./support/AsymptoticNotation.js";

function compare(a, b, domain) {
    return compareAsymptoticGrowth(parse(a), parse(b), domain);
}

function equivalent(a, b, domain) {
    const expected = { comparison: 0, relation: "equivalent" };
    assert.deepEqual(compare(a, b, domain), expected, a + " ≍ " + b);
    assert.deepEqual(compare(b, a, domain), expected, b + " ≍ " + a);
}

function smaller(a, b) {
    assert.deepEqual(compare(a, b), { comparison: -1, relation: "smaller" }, a + " < " + b);
    assert.deepEqual(compare(b, a), { comparison: 1, relation: "larger" }, b + " > " + a);
}

test("oráculo: distingue todos los pares de la jerarquía sin tolerancias numéricas", () => {
    const chain = [
        "1", "log log log n", "log log n", "log n", "log^3 n",
        "n^(1/3)", "√n", "n / log n", "n", "n log n", "n^1.005",
        "n^100", "1.618034^n", "2^n", "n 2^n", "3^n", "n!", "n n!", "(n!)^2"
    ];
    for (const [i, left] of chain.entries()) {
        for (const right of chain.slice(i + 1)) {
            smaller(left, right);
        }
    }
});

test("oráculo: no redondea exponentes, potencias de log ni bases exponenciales", () => {
    const close = "1.00000000000000000001";
    assert.equal(Number(close), 1);
    smaller("n", "n^" + close);
    smaller("log n", "log^" + close + " n");
    smaller("2^n", "2.00000000000000000001^n");
    smaller("n^0.3333333333333333", "n^(1/3)");
    equivalent("n^0.1 n^0.2", "n^0.3");
});

test("oráculo: factores constantes, potencias, logaritmos y desplazamientos", () => {
    for (const [a, b] of [
        ["Ω(7 n + 2)", "Θ(n)"], ["sqrt(n)", "n^(1/2)"],
        ["(n^0.5)^3", "n^(3/2)"], ["n^2 / n", "n"],
        ["n^2 + n log n", "n^2"], ["n^-1", "1/n"],
        ["n^2 - n log n", "n^2"], ["n * (n - 1) / 2", "n^2"],
        ["log_3 n", "ln n"], ["log(n^3)", "lg n"], ["log(n!)", "n log n"],
        ["log(3^n)", "n"], ["log(log(n^2))", "log log n"],
        ["2^(2 n + 3)", "4^n"], ["2^n 3^n", "6^n"], ["(2^n)^2", "4^n"],
        ["(n + 1)!", "n n!"], ["n! / (n - 1)!", "n"],
        ["min(n, n log n)", "n"], ["max(1, √n)", "√n"],
        ["PISO(n/2)", "TECHO(n)"], ["floor(log n)", "ceil(ln n)"]
    ]) {
        equivalent(a, b);
    }
});

test("oráculo: ordenar por dimensión evita proyectar la entrada sobre m = n", () => {
    for (const [a, b] of [
        ["n m", "n^2"], ["n", "m"], ["n log m", "n log n"],
        ["n^2 + m", "n + m^2"], ["2^n", "m!"]
    ]) {
        for (const [x, y] of [[a, b], [b, a]]) {
            assert.deepEqual(compare(x, y), { comparison: null, relation: "incomparable" }, x + " vs " + y);
        }
    }
    equivalent("n + m", "max(m, n)");
    equivalent("m n + n", "n m");
    equivalent("n^2 + m^2", "(n+m)^2");
    equivalent("log(n m)", "log m + log n");
    equivalent("2^(n+m)", "2^m 2^n");
    smaller("2 n", "n + m");
    smaller("n + m", "n m");
    smaller("n m", "n^2 m");
});

test("oráculo: sólo acepta identidades justificadas, nunca valores muestreados", () => {
    const byN = { dimensions: ["n"] };
    const interval = { ...byN, definitions: { r: "p + n - 1" } };
    equivalent("r - p", "n", interval);
    equivalent("(q - p) + (r - q)", "n", interval);
    equivalent("log n", "log b", { dimensions: ["b"], definitions: { n: "b" } });
    equivalent("n m", "n^2", { ...byN, definitions: { m: "n" } });
    assert.equal(compare("n m", "n^2", byN).reason, "undeclared-dimension");
    assert.equal(compare("r - p", "n", byN).relation, "unverified");
    assert.equal(compare("q - p", "n", interval).relation, "unverified");
    const cycle = { definitions: { n: "m", m: "n" } };
    assert.equal(compare("n", "n", cycle).reason, "cyclic-definition");
});

test("oráculo: distingue el total de celdas de las dimensiones libres", () => {
    const byN = { dimensions: ["n"], definitions: { m: "n^2" } };
    equivalent("n + m", "n^2", byN);
    equivalent("n + m", "n k", { dimensions: ["n", "k"], definitions: { m: "n k" } });
    assert.notEqual(compare("n + m", "n^2", { dimensions: ["n", "m"] }).comparison, 0);
    assert.equal(compare("n + m", "n^2", { ...byN, definitions: { m: "k^2" } }).reason, "undeclared-dimension");
    assert.equal(compare("n + m", "n^2", { ...byN, definitions: { m: "m^2" } }).reason, "cyclic-definition");
});

test("oráculo: no inventa equivalencia, desigualdad ni signo si falta una prueba", () => {
    for (const [a, b] of [
        ["n - m", "n"], ["n - n", "1"], ["n / 0", "n"],
        ["n^2 - n^2", "n^2"], ["log(0)", "1"],
        ["n / (n + m)", "1"], ["min(n, m)", "n"],
        ["(2 n)!", "n!"], ["2^(log n)", "n"], ["2^(n^2)", "2^n"],
        ["log_1 n", "log n"], ["log(n / m)", "1"], ["floor(1/n)", "1/n"],
        ["n^2 + m^2 + n m", "n^2 + m^2"], ["2^(999999 n)", "2^n"]
    ]) {
        for (const [x, y] of [[a, b], [b, a]]) {
            const result = compare(x, y);
            assert.equal(result.comparison, null, x + " vs " + y);
            assert.equal(result.relation, "unverified");
            assert.ok(result.reason);
        }
    }
});
