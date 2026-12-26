import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

function loop(body, { start = "0", guard = "i < Longitud(A)", extra = [] } = {}) {
    return [
        "F(A[])",
        "    i = " + start,
        "    fase = 0",
        ...extra.map(line => "    " + line),
        "    mientras " + guard,
        ...body.map(line => "        " + line),
        "    retornar i"
    ].join("\n");
}

function phases(count, step = "i = i + 1") {
    const body = ["si fase == 0", "    fase = 1"];
    for (let i = 1; i < count - 1; i++) {
        body.push("sino si fase == " + i, "    fase = " + (i + 1));
    }
    return [...body, "sino", "    " + step, "    fase = 0"];
}

function analyze(source) {
    const { report, summary, termination } = analyzeCoverageCase({
        source, functionName: "F", scenario: "both"
    });
    const analysis = report.statementsCost[0].instructions.find(item => item.iterationAnalysis).iterationAnalysis;
    return { analysis, termination, ...summary.functions.find(fn => fn.name === "F").scenarios };
}

function tight(source, notation = "O(n)") {
    const { analysis, termination, best, worst } = analyze(source);
    assert.equal(termination, "terminates", source);
    for (const scenario of [best, worst]) {
        assert.equal(scenario.outcome, "exact", source);
        assert.equal(scenario.notation, notation, source);
    }
    assert.equal(analysis.exact, false);
    assert.equal(analysis.boundKind, "upper");
    return analysis;
}

function unresolved(source) {
    const { analysis, termination } = analyze(source);
    assert.notEqual(termination, "terminates", source);
    assert.equal(analysis.termination.guaranteed, false, source);
    assert.notEqual(analysis.termination.status, "non-terminating", source);
    assert.equal(analysis.ranking, null);
}

test("la prueba cubre cualquier fase inicial y distingue vueltas de orden asintótico", () => {
    for (const count of [2, 3, 4]) {
        const analysis = tight(loop(phases(count)));
        const transition = analysis.transition;
        assert.equal(transition.kind, "composed-transition");
        assert.deepEqual(transition.widths, Array(count).fill(count));
        assert.equal(transition.steps, count);
        assert.equal(transition.decrease, "additive");
        assert.equal(transition, analysis.termination.transition);
        assert.ok(Object.isFrozen(transition.measure.coefficients));
        assert.match(analysis.termination.evidence.join(" "), new RegExp(count + " vueltas"));
        assert.doesNotMatch(analysis.termination.evidence.join(" "), /Cada camino|Cada vuelta/);
        assert.equal(analysis.trajectory, null);
        assert.equal(analysis.ranking.exitValues.size, 0);
    }
});

test("una vuelta puede deshacer parte del avance si el par completo progresa", () => {
    const body = ["si fase == 0", "    i = i - 1", "    fase = 1",
        "sino", "    i = i + 2", "    fase = 0"];
    assert.equal(tight(loop(body)).transition.steps, 2);
    unresolved(loop(body.map(line => line.replace("+ 2", "+ 1"))));
});

test("oráculo finito: 64 máquinas de dos estados, sin suponer una fase inicial", () => {
    // Para todo tamaño, termina si y sólo si cada ciclo del grafo de
    // estados tiene peso positivo. Hay dos posibles bucles propios y
    // un único ciclo de longitud dos. El prefijo transitorio no cuenta.
    const choices = [-1, 0, 1, 2].flatMap(step => [0, 1].map(next => ({ step, next })));
    const branch = ({ step, next }) => [
        "    i = i " + (step < 0 ? "- " : "+ ") + Math.abs(step),
        "    fase = " + next
    ];
    for (const a of choices) {
        for (const b of choices) {
            const expected = (a.next !== 0 || a.step > 0) &&
                (b.next !== 1 || b.step > 0) &&
                (a.next !== 1 || b.next !== 0 || a.step + b.step > 0);
            const source = loop(["si fase == 0", ...branch(a), "sino", ...branch(b)])
                .replace("F(A[])", "F(A[], fase)").replace("    fase = 0\n", "");
            const { termination } = analyze(source);
            assert.equal(termination === "terminates", expected, source);
        }
    }
});

test("se componen ambos extremos de la guarda y temporales escritos en orden", () => {
    const body = [...phases(2, "t = i + 1"), "    i = t", "    j = j - 1"];
    const analysis = tight(loop(body, { extra: ["j = Longitud(A)"], guard: "i < j" }));
    assert.deepEqual({ ...analysis.transition.measure.coefficients }, { "^i": -1, "^j": 1 });
});

test("intercambiar dos contadores no basta: debe haber progreso en la composición", () => {
    const body = ["t = i", "i = j", "j = t + 1"];
    const { analysis } = analyze(loop(body, { extra: ["j = 0"] }));
    assert.equal(analysis.termination.guaranteed, true);
    assert.equal(analysis.transition.steps, 2);
    unresolved(loop(["t = i", "i = j", "j = t"], { extra: ["j = 1"] }));
});

test("una bandera que alterna es distinta de una que queda desactivada", () => {
    const program = update => loop(["si fase", "    i = i + 1", update])
        .replace("fase = 0", "fase = VERDAD");
    assert.equal(tight(program("fase = no fase")).transition.steps, 2);
    unresolved(program("fase = FALSO"));
    unresolved(program("leer fase"));
});

test("la contracción por bloques exige redondeo, no una división real", () => {
    const desc = { start: "Longitud(A)", guard: "i > 0" };
    const { transition } = tight(loop(phases(2, "i = Piso(i / 2)"), desc), "O(log n)");
    assert.equal(transition.decrease, "halving");
    unresolved(loop(phases(2, "i = i / 2"), desc));
    unresolved(loop(phases(2), { start: "0.5", guard: "i < 1" }));
});

test("la paridad sólo excluye pasos consecutivos incompatibles", () => {
    const countdown = (check, step) => loop([
        "si " + check, "    i = Piso(i / 2)", "sino", "    i = i - " + step
    ], { start: "Longitud(A)", guard: "i > 0" });
    for (const guard of ["i % 2 == 0", "0 == (i % 2)"]) {
        const { transition } = tight(countdown(guard, 1), "O(log n)");
        assert.deepEqual(transition.widths, [2, 3]);
        assert.equal(transition.decrease, "halving");
    }
    // Con un paso par, una entrada impar puede restar hasta el final.
    for (const source of [countdown("i % 2 == 0", 2), countdown("i % 3 == 0", 1)]) {
        assert.notEqual(analyze(source).worst.notation, "O(log n)");
    }
});

test("un testigo puede desactivar una bandera o conservarla durante todo el recorrido", () => {
    const source = loop(["si A[i] == x", "    activo = FALSO", "sino", "    i = i + 1"], {
        guard: "i < Longitud(A) y activo", extra: ["activo = VERDAD"]
    }).replace("F(A[])", "F(A[], x)");
    const { best, worst, analysis } = analyze(source);
    assert.deepEqual([best.outcome, best.notation], ["exact", "O(1)"]);
    assert.deepEqual([worst.outcome, worst.notation], ["exact", "O(n)"]);
    assert.deepEqual(analysis.ranking.flags[0].after, [false, true]);
    unresolved(source.replace("activo = FALSO", "leer activo"));
});

test("un paso inicial no certifica el sufijo; las entradas opacas siguen siendo factibles", () => {
    unresolved(loop(["si fase == 0", "    i = i + 1", "    fase = 1", "sino", "    fase = 1"]));
    unresolved(loop(["si A[i] > 0", "    i = i + 1", "sino", "    leer i"]));
    unresolved(loop([...phases(2), "leer fase"]));
    unresolved(loop([...phases(2), "Agregar(B, 0)"], { extra: ["B = A"] }));
});

test("los retornos acortan la ejecución y no cuentan como retroaristas", () => {
    const { analysis, best } = analyze(loop([...phases(2), "si i == 2", "    retornar i"]));
    assert.equal(analysis.termination.guaranteed, true);
    assert.equal(analysis.ranking.hasExit, true);
    assert.notEqual(best.outcome, "exact");
    assert.equal(analyze(loop(["si fase == 0", "    fase = 1", "sino", "    retornar i"],
        { guard: "VERDAD" })).termination, "may-terminate");
});

test("pasos variables: el paso más rápido acota por abajo sin fijar un conteo exacto", () => {
    tight(loop(["si i % 2 == 0", "    i = i + 1", "sino", "    i = i + 2"]));
    tight(loop(["si i % 2 == 0", "    i = i - 3", "sino", "    i = i - 7"],
        { start: "Longitud(A)", guard: "i > 0" }));
});

test("no se confunden límites de búsqueda con pruebas por muestreo", () => {
    unresolved(loop(phases(5)));
    const branches = Array.from({ length: 7 }, (_, k) => ["si A[i] > " + k, "    fase = " + k]);
    unresolved(loop(branches.flat()));
    const overflow = loop([...branches.flat(), "si fase == 1", "    retornar i"], { guard: "VERDAD" });
    unresolved(overflow);
    assert.equal(analyze(overflow).analysis.code, "CLRS_ITERATION_UPDATE_PATH_LIMIT");
});

test("la ejecución instrumentada confirma bloques completos y un último bloque parcial", async () => {
    for (const count of [2, 3, 4]) {
        const source = loop(["vueltas = vueltas + 1", ...phases(count)], {
            extra: ["vueltas = 0"]
        }).replace("retornar i", "retornar vueltas");
        const { transition } = tight(source);
        const compiled = await compileMeasuredFunction(source, "F");
        for (const n of [0, 1, 2, 7, 32]) {
            const run = await compiled.invoke([Array(n).fill(0)]);
            assert.equal(run.status, "returned");
            assert.equal(run.value, transition.steps * n);
        }
    }
    const partial = loop(["vueltas = vueltas + 1", "si fase == 0", "    i = i + 1",
        "    fase = 1", "sino", "    fase = 0"], { extra: ["vueltas = 0"] })
        .replace("retornar i", "retornar vueltas");
    const { transition } = tight(partial);
    const compiled = await compileMeasuredFunction(partial, "F");
    const run = await compiled.invoke([Array(10).fill(0)]);
    assert.equal(run.value, transition.steps * 10 - 1);
});
