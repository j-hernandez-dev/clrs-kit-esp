import assert from "node:assert/strict";
import test from "node:test";

import { metamorphicCatalog } from "./fixtures/complexity-metamorphic-catalog.js";
import { checkPair, checkTransformations, compareClaims } from "./support/ComplexityMetamorphic.js";
import { generateTransformations, TRANSFORMATIONS } from "./support/ComplexityTransformations.js";

const catalog = metamorphicCatalog();
const get = id => catalog.find(item => item.id === id);

test("las transformaciones son deterministas y respetan el alcance léxico", () => {
    const entry = {
        functionName: "F",
        source: [
            "G()", "    i = 10", "    retornar i",
            "F(A[])", "    i = 1", "    auxLocal = 2", '    escribir "i"', "    retornar i + auxLocal"
        ].join("\n")
    };
    const variants = generateTransformations(entry);
    assert.deepEqual(variants, generateTransformations(entry));
    const renamed = variants.find(item => item.rule === "rename-local").source;
    assert.match(renamed, /G\(\)\n    i = 10\n    retornar i/u);
    assert.match(renamed, /auxLocal_ = 1/u);
    assert.match(renamed, /escribir "i"\n    retornar auxLocal_ \+ auxLocal/u);
    assert.throws(() => generateTransformations(entry, ["invalid"]), RangeError);
    assert.throws(() => metamorphicCatalog({ seed: -1 }), RangeError);
});

test("los recorridos ascendente y descendente conservan los límites y los efectos", async () => {
    const dynamic = {
        functionName: "F", inputs: { small: n => [Array(n).fill(1)] },
        source: ["F(A[])", "    para i = 0 hasta Longitud(A) - 1", "        Eliminar(A, 0)", "    retornar A"].join("\n")
    };
    for (const entry of [dynamic, get("horner")]) {
        const [{ source }] = generateTransformations(entry, ["for-while"]);
        const result = await checkPair(entry, source);
        assert.ok(result.changes, JSON.stringify(result));
    }
});

test("no se certifican cambios de valor, escritura, alias, mutación o ejecuciones inconclusas", async () => {
    const entry = {
        functionName: "F", inputs: { uno: () => [[1, 2]] },
        source: "F(A[])\n    escribir 1\n    retornar A"
    };
    const inspect = async (body, options) =>
        checkPair(entry, "F(A[])\n    " + body.replaceAll("\n", "\n    "), { sizes: [2], ...options });
    for (const [program, field] of [
        ["escribir 1\nretornar 0", "value"],
        ["escribir 2\nretornar A", "output"],
        ["escribir 1\nretornar Copiar(A)", "alias"],
        ["escribir 1\nB = Copiar(A)\nA[0] = 3\nretornar B", "args"]
    ]) {
        const result = await inspect(program);
        assert.equal(result.status, "different-behavior");
        assert.equal(result.field, field);
        assert.ok(!result.changes);
    }
    const loop = await inspect("mientras VERDAD\n    escribir 1", { budget: 10 });
    assert.equal(loop.status, "incomplete");
    assert.equal(loop.after, "exhausted");
    const recursive = await inspect("retornar F(A)");
    assert.equal(recursive.status, "incomplete");
    assert.equal(recursive.after, "depth");
    assert.equal((await inspect('LanzarError("prueba")')).status, "incomplete");
});

test("las pérdidas de precisión se distinguen de las conclusiones incompatibles", () => {
    const exact = notation => ({ notation, outcome: "exact" });
    const lower = notation => ({ notation, outcome: "lower-bound" });
    const upper = notation => ({ notation, outcome: "upper-bound" });
    const compare = (a, b) => compareClaims(a, b).status;
    assert.equal(compare(exact("n + n"), exact("2 n")), "stable");
    assert.equal(compare(exact("n"), exact("n^1.005")), "conflict");
    assert.equal(compare(exact("n m"), exact("n^2")), "conflict");
    assert.equal(compare(lower("n^2"), upper("n")), "conflict");
    assert.equal(compare(lower("n"), upper("n^2")), "changed");
    assert.equal(compare(upper("n"), upper("n^2")), "loss");
    assert.equal(compare(lower("n"), lower("n^2")), "gain");
    assert.equal(compare(exact("n"), upper("n")), "loss");
    assert.equal(compare(exact("n"), { ...exact("1"), conditions: ["n > 1"] }), "loss");
    assert.equal(compare(exact("O(?)"), exact("O(?)")), "inconclusive");
    assert.equal(compare(exact("2^(lg n)"), exact("n")), "inconclusive");
});

test("el corpus de desarrollo preserva comportamiento, cotas y terminación en las 38 reescrituras", async () => {
    let pairs = 0;
    const observed = new Set();
    for (const entry of catalog.filter(item => item.group === "reference")) {
        const results = await checkTransformations(entry, { maxAttempts: 0 });
        assert.ok(results.length, entry.id);
        for (const pair of results) {
            observed.add(pair.rule);
            const key = pair.id + "/" + pair.rule;
            pairs++;
            assert.equal(pair.executions, entry.domain.dimensions.length === 2 ? 24 : 8, key);
            assert.ok(pair.changes, key);
            for (const scenario of ["best", "worst"]) {
                const change = pair.changes[scenario];
                assert.equal(change.reference.before, "compatible", key);
                assert.notEqual(change.reference.after, "refuted", key);
            }
            assert.equal(pair.status, "stable", key);
        }
    }
    assert.deepEqual(observed, new Set(TRANSFORMATIONS));
    assert.equal(pairs, 38);
});

test("los controles quedan fuera de la puntuación y los pares reducidos reproducen el hallazgo", async () => {
    for (const entry of catalog.filter(item => item.group === "adversarial")) {
        const [pair] = await checkTransformations(entry);
        assert.equal(pair.executions, 8, entry.id);
        assert.ok(pair.changes, entry.id);
        if (["alias", "cortocircuito-y", "cortocircuito-o", "sum-literal"].includes(entry.id)) {
            const order = entry.id === "alias" ? "n^2" : entry.id === "sum-literal" ? "n" : "1";
            assert.equal(pair.status, "stable");
            assert.equal(pair.changes.termination.status, "stable");
            for (const scenario of ["best", "worst"]) {
                const { before, after, reference } = pair.changes[scenario];
                assert.equal(reference.expected, order);
                assert.deepEqual(before, after);
                assert.equal(reference.before, "compatible");
                assert.equal(reference.after, "compatible");
                assert.equal(before.outcome, "exact");
                assert.equal(before.notation, "O(" + order + ")");
                if (order !== "1") assert.deepEqual(before.termination, ["terminates"]);
            }
            continue;
        }
        if (["stable", "gain"].includes(pair.status)) {
            assert.equal(pair.changes.worst.reference.before, "compatible");
            continue;
        }
        assert.ok(["conflict", "refuted"].includes(pair.status), entry.id);
        for (const scenario of ["best", "worst"]) {
            assert.equal(pair.changes[scenario].reference.before, "refuted");
            assert.notEqual(pair.changes[scenario].reference.after, "refuted");
        }
        const { source, variant, attempts } = pair.reduction;
        assert.ok(attempts <= 32);
        assert.equal(variant, entry.rewrite(source));
        const replay = await checkPair({ ...entry, source }, variant);
        assert.equal(replay.status, pair.status);
        assert.deepEqual(replay.changes, pair.changes);
    }
});

test("la reducción conserva el síntoma, respeta el presupuesto y no depende del azar", async () => {
    const entry = get("sum-literal");
    // Los cuatro controles reales ya son estables. Inyectar el orden
    // histórico falso sólo aquí permite seguir probando el reductor.
    const padded = { ...entry, expected: { best: "n^2", worst: "n^2" },
        source: "AJENA(z)\n    retornar z\n" + entry.source };
    const [pair] = await checkTransformations(padded);
    assert.equal(pair.status, "refuted");
    assert.ok(pair.reduction.removedLines >= 2);
    assert.doesNotMatch(pair.reduction.source, /AJENA/u);
    assert.match(pair.reduction.source, /s = 0/u);
    const [again] = await checkTransformations(padded);
    assert.deepEqual(again.reduction, pair.reduction);
    const [limited] = await checkTransformations(padded, { maxAttempts: 1 });
    assert.equal(limited.reduction.attempts, 1);
    assert.ok(limited.reduction.exhausted);
});

test("las semillas reproducen ciclos y recursión y se alcanza el cuerpo recursivo real", async () => {
    const generate = () => metamorphicCatalog({ seed: 1, count: 1 }).filter(item => item.group === "generated");
    const programs = generate();
    assert.deepEqual(programs.map(item => item.source), generate().map(item => item.source));
    assert.equal(programs.length, 2);
    for (const entry of programs) {
        const [pair] = await checkTransformations(entry, { rule: "guard-identity", maxAttempts: 0 });
        assert.equal(pair.executions, 20);
        assert.equal(pair.status, "stable", entry.id);
    }
});

test("explicitar el ciclo dentro de la recursión conserva la cota cuadrática de ambos escenarios", async () => {
    const entry = metamorphicCatalog({ seed: 2, count: 1 }).find(item => item.id === "recursion-2");
    const [pair] = await checkTransformations(entry, { rule: "for-while", maxAttempts: 0 });
    assert.equal(pair.status, "stable");
    for (const scenario of ["best", "worst"]) {
        const { after } = pair.changes[scenario];
        assert.equal(after.outcome, "exact");
        assert.equal(after.notation, "O(n^2)");
    }
});
