import test from "node:test";
import assert from "node:assert/strict";
import { Octagon } from "../src/complex/abstract-domain/Octagon.js";
import { SymbolicValueResolver } from "../src/complex/iteration/SymbolicValueResolver.js";
import { FactContext, joinContexts, mayGrowArray } from "../src/complex/scenario/FactContext.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { toAffine } from "../src/complex/scenario/AffineReading.js";
import { parseSource } from "./support/ProgramReader.js";

function expression(text) {
    const { ast } = parseSource("F(A[])\n    t = " + text);
    return ast.statements[0].body.statements[0].right;
}

const affine = text => toAffine(expression(text));
const fact = (text, strict = false) => ({ affine: affine(text), strict });

test("cierre transitivo con holguras, igualdad, contradicción y fronteras no enteras", () => {
    const base = FactContext.empty().assume(expression("a + 2 <= b y b <= c y c - 1 <= d"));
    assert.equal(base.decide("<=", affine("a + 1 - d")), true);
    assert.equal(base.decide("<", affine("a + 1 - d")), null);
    const equal = base.assume(expression("d <= a + 1"));
    assert.equal(equal.decide("==", affine("a + 1 - d")), true);
    assert.equal(equal.assume(expression("a + 1 < d")).unreachable, true);
    const restored = FactContext.fromFacts([...equal.facts(), {
        kind: "inequality", ...fact("d - a - 1", true)
    }]);
    assert.equal(restored.unreachable, true);
    const strict = base.assume(expression("b < c"));
    assert.equal(strict.decide("<", affine("a + 1 - d")), true);
    assert.equal(strict.decide("<=", affine("a + 1.5 - d")), null);
    assert.equal(strict.decide("!=", affine("a + 1 - d")), true);
});

test("cierre fuerte: suma, signos opuestos y cotas unarias", () => {
    const domain = Octagon.from([fact("7 - x - w"), fact("w - z", true), fact("z - x")]);
    assert.equal(domain.decide("<", affine("x + z - 7")), true);
    assert.equal(domain.decide("<", affine("x - 3.5")), true);
    assert.equal(domain.decide("<=", affine("x - 3")), null);
    const bounds = Octagon.from([fact("x - 2"), fact("w - 3", true)]);
    assert.equal(bounds.decide(">", affine("x + w - 5")), true);
    assert.equal(bounds.extend([fact("5 - x - w")]).bottom, true);
});

test("la proyección conserva consecuencias entre variables vivas y no reutiliza el valor leído", () => {
    const before = FactContext.empty().assume(expression("a < b y b <= c"));
    const after = before.kill(["b"]);
    assert.equal(after.decide("<", affine("a - c")), true);
    assert.equal(after.decide("<", affine("a - b")), null);
    const copied = FactContext.empty()
        .assign(expression("i"), expression("n - 1"))
        .assign(expression("j"), expression("n")).kill(["n"]);
    assert.equal(copied.decide("==", affine("i + 1 - j")), true);
    const resolver = new SymbolicValueResolver();
    resolver.assume(expression("a < b y b <= c"));
    const snapshot = resolver.snapshot();
    resolver.define("b");
    assert.equal(resolver.evaluateCondition(expression("a < b")), null);
    assert.equal(resolver.evaluateCondition(expression("a < c")), true);
    assert.equal(SymbolicValueResolver.fromSnapshot(snapshot).evaluateCondition(expression("a < b")), true);
});

test("la unión conserva la envolvente común aunque las ramas no compartan una sola guarda", () => {
    const root = FactContext.empty();
    const left = root.assume(expression("x + 1 <= u y u <= z"));
    const right = root.assume(expression("x < v y v <= z"));
    const merged = joinContexts([left, right, FactContext.unreachable()]);
    assert.equal(merged.decide("<", affine("x - z")), true);
    assert.equal(merged.decide("<=", affine("x + 1 - z")), null);
    assert.equal(joinContexts([left, root]).decide("<", affine("x - z")), null);
    const a = root.assign(expression("i"), expression("n - 1"));
    const b = root.assign(expression("i"), expression("n + 2"));
    const interval = joinContexts([a, b]);
    assert.equal(interval.decide(">=", affine("i + 1 - n")), true);
    assert.equal(interval.decide("<=", affine("i - 2 - n")), true);
    assert.equal(interval.decide("==", affine("i - n")), null);
});

test("los índices usan el cierre sólo mientras la longitud sigue vigente", () => {
    const context = FactContext.empty().assume(expression("0 <= i y i <= j y j <= k y k < Longitud(A)"));
    assert.equal(mayGrowArray(context, expression("A[i]")), false);
    const changed = context.kill(["Longitud(A)"]);
    assert.equal(mayGrowArray(changed, expression("A[i]")), true);
    assert.equal(changed.decide("<=", affine("i - k")), true);
    assert.equal(context.decide("<", affine("i - Longitud(B)")), null);
});

test("una asignación afín desplaza o refleja cotas; una opaca olvida el destino", () => {
    const resolver = new SymbolicValueResolver();
    resolver.assume(expression("a < b y b <= c"));
    resolver.assign("a", expression("a + 2"));
    assert.equal(resolver.evaluateCondition(expression("a < c")), null);
    assert.equal(resolver.evaluateCondition(expression("a < c + 2")), true);
    resolver.assign("a", expression("2 - a"));
    assert.equal(resolver.evaluateCondition(expression("a + c > 0")), true);
    resolver.assign("a", expression("b * c"));
    assert.equal(resolver.evaluateCondition(expression("a + c > 0")), null);
    assert.equal(resolver.evaluateCondition(expression("b <= c")), true);
});

test("sin simular llamadas, productos de dos variables ni promesas fuera del presupuesto", () => {
    const root = new SymbolicValueResolver();
    root.assume(expression("a < b o b < c"));
    assert.equal(root.evaluateCondition(expression("a < c")), null);
    root.assume(expression("a * b < c"));
    assert.equal(root.evaluateCondition(expression("a * b < c")), null);
    const chain = Array.from({ length: 50 }, (_, i) => ({
        affine: { coefficients: { ["n" + i]: 1, ["n" + (i + 1)]: -1 }, constant: 0 },
        strict: true
    }));
    const limited = Octagon.from(chain);
    assert.equal(limited.bottom, false);
    assert.equal(limited.decide(">", affine("n0 - n50")), null);
    assert.equal(Octagon.from([fact("a - 0.1")]).decide(">", affine("a")), null);
});

function analyze(source) {
    const { summary, report } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const { best, worst } = summary.functions.find(fn => fn.name === "F").scenarios;
    return { best, worst, expression: report.statementsCost.at(-1).expression };
}

const guardedLoop = (guard, condition) => [
    "F(A[], a, b, c, d)",
    "    si " + guard,
    "        si " + condition,
    "            para i = 1 hasta Longitud(A)",
    "                escribir i",
    "    retornar 0"
].join("\n");

test("una rama vacía por transitividad no aporta el costo de su ciclo al informe", () => {
    for (const [guard, test] of [
        ["a < b y b <= c y c <= d", "d <= a"],
        ["a + b <= 5 y c < b", "a + c >= 5"],
        ["a <= b y b <= c y c <= a", "a != c"]
    ]) {
        const result = analyze(guardedLoop(guard, test));
        for (const scenario of [result.best, result.worst]) {
            assert.equal(scenario.outcome, "exact");
            assert.equal(scenario.notation, "O(1)");
        }
        assert.doesNotMatch(result.expression, /Longitud|\?/u);
    }
    const possible = analyze(guardedLoop("a <= b y b <= c y c <= d", "d <= a"));
    assert.equal(possible.worst.notation, "O(n)");
    assert.equal(possible.worst.outcome, "exact");
});

test("una unión phi conserva el intervalo relativo, sin fijar una sola alternativa", () => {
    const program = [
        "F(A[], n, b)",
        "    i = 0",
        "    si b",
        "        i = n - 1",
        "    sino",
        "        i = n + 2",
        "    si i > n + 2",
        "        escribir Unir(A, \"\")",
        "    retornar 0"
    ].join("\n");
    assert.equal(analyze(program).worst.notation, "O(1)");
    // El parámetro n ya existe: m es la medida de Longitud(A).
    assert.equal(analyze(program.replace("i >", "i >=")).worst.notation, "O(m)");
});

test("la guarda de la primera vuelta no se congela tras la retroarista", () => {
    const program = [
        "F(A[])",
        "    i = 0",
        "    para j = 1 hasta Longitud(A)",
        "        si i > 0",
        "            escribir Unir(A, \"\")",
        "        i = i + 1",
        "    retornar i"
    ].join("\n");
    assert.equal(analyze(program).worst.notation, "O(n^2)");
});

test("las contradicciones dentro de una guarda y su disyunción complementaria son duales", () => {
    const source = condition => [
        "F(A[], a, b, c, d)",
        "    si " + condition,
        "        para i = 1 hasta Longitud(A)",
        "            escribir i",
        "    retornar 0"
    ].join("\n");
    const impossible = analyze(source("a < b y b <= c y c <= d y d <= a"));
    assert.equal(impossible.worst.notation, "O(1)");
    const tautology = analyze(source("a >= b o b > c o c > d o d > a"));
    assert.equal(tautology.best.notation, "O(n)");
    assert.equal(tautology.worst.notation, "O(n)");
});

test("una bandera que sólo toma 0 y 1 no activa una rama reservada a 2", () => {
    const code = [
        "F(A[], x)",
        "    m = 0",
        "    si A[0] > x",
        "        m = 1",
        "    si m == 2",
        "        para i = 1 hasta Longitud(A)",
        "            escribir i",
        "    retornar m"
    ].join("\n");
    assert.equal(analyze(code).worst.notation, "O(1)");
    assert.equal(analyze(code.replace("m == 2", "m == 1")).worst.notation, "O(n)");
});

test("un retorno en un rango vacío no acorta el mejor caso del ciclo exterior", () => {
    const result = analyze([
        "F(A[], x)",
        "    c = 0",
        "    para i = 1 hasta Longitud(A) - 1",
        "        para j = i hasta i - 1",
        "            si A[i] == x",
        "                retornar c",
        "        para k = 0 hasta i - 1",
        "            c = c + 1",
        "    retornar c"
    ].join("\n"));
    for (const scenario of [result.best, result.worst]) {
        assert.equal(scenario.outcome, "exact");
        assert.equal(scenario.notation, "O(n^2)");
    }
});

test("contraste finito: ninguna relación afirmada excluye un estado concreto admisible", () => {
    const points = [];
    const grid = [-2, -1, -0.5, 0, 0.5, 1, 2];
    for (const x of grid) for (const w of grid) for (const z of grid) points.push({ x, w, z });
    const planes = [
        "x", "w", "z", "x - w", "w - z", "z - x", "x + w", "x + z", "w + z",
        "w - x", "z - w", "x - z", "-x - w", "-x - z", "-w - z", "-x", "-w", "-z"
    ].map(affine);
    const value = (plane, point) => plane.constant + Object.entries(plane.coefficients)
        .reduce((total, [name, coefficient]) => total + coefficient * point[name], 0);
    const comparisons = {
        ">": x => x > 0, ">=": x => x >= 0, "==": x => x === 0,
        "<": x => x < 0, "<=": x => x <= 0, "!=": x => x !== 0
    };
    let seed = 11;
    const next = n => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed % n;
    };
    let checks = 0;
    for (let i = 0; i < 80; ++i) {
        const guards = Array.from({ length: 5 }, () => ({
            affine: { ...planes[next(planes.length)], constant: grid[next(grid.length)] },
            strict: next(3) === 1
        }));
        const live = points.filter(point => guards.every(g =>
            g.strict ? value(g.affine, point) > 0 : value(g.affine, point) >= 0
        ));
        if (!live.length) continue; // La rejilla no demuestra que un dominio sea vacío.
        const domain = Octagon.from(guards);
        assert.equal(domain.bottom, false);
        for (const query of planes) {
            const values = live.map(point => value(query, point));
            for (const [op, check] of Object.entries(comparisons)) {
                const answer = domain.decide(op, query);
                if (answer == null) continue;
                checks++;
                assert.ok(values.every(v => check(v) === answer), JSON.stringify({ guards, query, op }));
            }
        }
    }
    assert.ok(checks > 500);
});
