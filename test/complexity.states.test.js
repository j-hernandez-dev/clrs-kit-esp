import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { describeStructuralSizes } from "../src/complex/report/ScenarioBounds.js";

const matrix = `F(G[][], n, s)
    visitado = []
    para v = 0 hasta n - 1
        visitado[v] = FALSO
    cola = []
    cola[0] = s
    cabeza = 0
    final = 1
    visitado[s] = VERDAD
    mientras cabeza < final
        u = cola[cabeza]
        cabeza = cabeza + 1
        para v = 0 hasta n - 1
            si G[u][v] == 1 y no visitado[v]
                visitado[v] = VERDAD
                cola[final] = v
                final = final + 1
    retornar visitado`;

const lists = `F(G[][], s)
    n = Longitud(G)
    visitado = []
    para v = 0 hasta n - 1
        visitado[v] = FALSO
    cola = []
    cola[0] = s
    cabeza = 0
    final = 1
    visitado[s] = VERDAD
    mientras cabeza < final
        u = cola[cabeza]
        cabeza = cabeza + 1
        para k = 0 hasta Longitud(G[u]) - 1
            v = G[u][k]
            si visitado[v] == FALSO
                visitado[v] = VERDAD
                cola[final] = v
                final = final + 1
    retornar visitado`;

const band = `F(P[], V[], W)
    n = Longitud(P)
    T = []
    para w = 0 hasta W
        T[w] = 0
    para i = 0 hasta n - 1
        para w = W bajahasta P[i]
            si T[w - P[i]] + V[i] > T[w]
                T[w] = T[w - P[i]] + V[i]
    retornar T[W]`;

const tensor = `F(M[][][])
    s = 0
    para i = 0 hasta Longitud(M) - 1
        para j = 0 hasta Longitud(M[i]) - 1
            para k = 0 hasta Longitud(M[i][j]) - 1
                s = s + M[i][j][k]
    retornar s`;

const prefix = `F(M[][])
    T = []
    para i = 0 hasta Longitud(M) - 1
        T[i] = []
        para j = 0 hasta Longitud(M[i]) - 1
            T[i][j] = M[i][j]
            si j > 0
                T[i][j] = T[i][j] + T[i][j - 1]
    retornar T`;

const degrees = `F(G[][])
    grados = []
    para u = 0 hasta Longitud(G) - 1
        grados[u] = 0
    para u = 0 hasta Longitud(G) - 1
        para k = 0 hasta Longitud(G[u]) - 1
            v = G[u][k]
            grados[v] = grados[v] + 1
    retornar grados`;

const guarded = band.replace("para w = W bajahasta P[i]", "si P[i] >= 0\n            para w = W bajahasta P[i]")
    .replace("            si T", "                si T").replace("                T[w]", "                    T[w]");
const clipped = band.replace("bajahasta P[i]", "bajahasta Maximo(0, P[i])");

function analyze(source) {
    const { report, summary, termination } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const node = report.statementsCost.at(-1);
    const witnesses = node.executionOracles.filter(o => o.id.startsWith("state-"));
    return { report, termination, node, witnesses, ...summary.functions.at(-1).scenarios };
}

function exact(source, best, worst = best) {
    const result = analyze(source);
    assert.equal(result.termination, "terminates", source);
    for (const [actual, order] of [[result.best, best], [result.worst, worst]]) {
        assert.equal(actual.outcome, "exact", source);
        assert.equal(actual.notation, "O(" + order + ")", source);
        assert.deepEqual(actual.conditions, [], source);
    }
    return result;
}

test("la primera expansión de una frontera realiza el techo sobre una matriz", () => {
    const { node } = exact(matrix, "n", "n^2");
    assert.match(node.scenarioAsymptoticAnalysis.witnesses.worst.label, /primera fila/u);
    exact(matrix.replaceAll("visitado", "marca").replaceAll("cola", "pendientes")
        .replace("== 1", "== 7").replace("no marca[v]", "marca[v] == FALSO"), "n", "n^2");
});

test("las entradas repetidas cuentan, pero las filas se cobran una vez", () => {
    const { node } = exact(lists, "n", "n + m");
    assert.deepEqual(node.amortized.rules, ["distinct-rows"]);
    assert.match(describeStructuralSizes(node).join(" "), /total de celdas de G/u);
    exact(lists.replace("visitado[v] == FALSO", "v >= 0 y v < n y no visitado[v]"), "n", "n + m");
    const parents = lists.replace("    mientras", "    padre = []\n    mientras")
        .replace("cola[final] = v", "padre[v] = u\n                cola[final] = v");
    exact(parents, "n", "n + m");
    exact(degrees, "n + m");
});

test("no se inventa cobertura completa ni unicidad de los estados", () => {
    for (const source of [
        matrix.replace("cola[final] = v", "cola[final] = u"),
        matrix.replace("== 1 y", "== 1 y v < 3 y"),
        matrix.replace("visitado[v] = FALSO", "visitado[v] = VERDAD"),
        matrix.replace("cola[0] = s", "cola[0] = 0"),
        lists.replace("visitado[v] == FALSO", "no visitado[v]"),
        lists.replace("G[u][k]", "G[0][k]"),
        lists.replace("Longitud(G[u])", "Longitud(G[0])"),
        lists.replace("visitado[v] = VERDAD", "visitado[u] = VERDAD"),
        lists.replace("    mientras", "    otro = visitado\n    mientras"),
        lists.replace("    retornar", "        visitado[u] = FALSO\n    retornar"),
        lists.replace("    retornar", "        Agregar(G[u], u)\n    retornar")
    ]) assert.equal(analyze(source).witnesses.length, 0, source);
});

test("una franja acotada cubre como máximo la capacidad y alcanza ambos extremos", () => {
    for (const source of [
        guarded, clipped, guarded.replace("W bajahasta P[i]", "P[i] hasta W"),
        guarded.replace("P[i] >= 0", "P[i] > 0"),
        clipped.replace("Maximo(0, P[i])", "Maximo(P[i], 1)"),
        guarded.replace("P[i] >= 0", "P[i] >= 1 y P[i] <= W")
            .replace("W bajahasta P[i]", "0 hasta P[i]"),
        guarded.replace("P[i] >= 0", "0 <= P[i] y P[i] <= W"),
        clipped.replace("W bajahasta Maximo(0, P[i])", "0 hasta Minimo(P[i], W)")
    ]) {
        const { witnesses } = exact(source, "n + W", "n W");
        assert.equal(witnesses.length, 2);
    }
});

test("un dato estable no es un peso no negativo ni una dimensión acotada", () => {
    const result = analyze(band);
    assert.equal(result.termination, "terminates");
    assert.equal(result.best.outcome, "exact");
    assert.equal(result.best.notation, "O(n + W)");
    assert.equal(result.worst.outcome, "unknown");
    for (const source of [
        guarded.replace("si P[i]", "si V[i]"),
        guarded.replace("W bajahasta P[i]", "0 hasta P[i]"),
        guarded.replace("P[i] >= 0", "P[i] >= 2"),
        guarded.replace("P[i] >= 0", "P[i] <= W").replace("W bajahasta P[i]", "W * W bajahasta P[i]"),
        guarded.replace("si P[i]", "si P[0]"),
        guarded.replace("    retornar", "        P[i] = 1\n    retornar"),
        band.replace("T = []", "T = P"),
        clipped.replace("Longitud(P)", "Longitud(V)"),
        band.replace("bajahasta P[i]", "bajahasta P[0]")
    ]) assert.equal(analyze(source).witnesses.length, 0, source);
});

test("una tabla de salida independiente conserva los anchos de la entrada", () => {
    const { node } = exact(prefix, "n + m");
    assert.match(node.expression, /celdas\(M\)/u);
    const shared = prefix.replace("T[i] = []", "T[i] = M[i]")
        .replace("T[i][j] = M", "T[i][j + 1] = M");
    assert.notEqual(analyze(shared).worst.outcome, "exact");
});

test("las sumatorias de tensores irregulares cuentan por separado cada nivel", () => {
    const { node, report } = exact(tensor, "n + k + m");
    assert.match(node.expression, /celdas\(M, 3\)/u);
    assert.doesNotMatch(node.expression, /Longitud\(\w+\[/u);
    assert.match(presentCostLines(report)[0].hover, /nivel 3 de M/u);
    exact(tensor.replace("M[][][]", "M[][][][]").replace("s = s + M[i][j][k]",
        "para h = 0 hasta Longitud(M[i][j][k]) - 1\n                    s = s + M[i][j][k][h]"),
    "n + k + l + m");
});

test("no se suma el volumen si se omiten filas, se duplican o se alteran", () => {
    for (const source of [
        tensor.replace("j = 0", "j = 1"),
        tensor.replace("Longitud(M[i][j])", "Longitud(M[i][0])"),
        tensor.replace("s = s + M[i][j][k]", "M[i][j][k + 1] = 1"),
        tensor.replace("s = s + M[i][j][k]", "Agregar(M[i][j], k)"),
        tensor.replace("s = s + M[i][j][k]", "retornar 1")
    ]) assert.notEqual(analyze(source).worst.outcome, "exact", source);
});

test("el código compilado distingue estados vacíos, repetidos y densos", async () => {
    const square = (n, dense) => Array.from({ length: n }, () => Array(n).fill(Number(dense)));
    const weights = (n, dense) => [Array(n).fill(dense ? 1 : n + 1), Array(n).fill(1), n];
    for (const [source, input] of [
        [matrix, (n, dense) => [square(n, dense), n, 0]],
        [lists, (n, dense) => [Array.from({ length: n }, (_, i) =>
            i === (dense ? 0 : 1) ? Array(n * n).fill(0) : []), 0]],
        [band, weights], [guarded, weights], [clipped, weights],
        [tensor, (n, dense) => [Array.from({ length: n }, () => [Array(dense ? n : 1).fill(0)])]]
    ]) {
        const fn = await compileMeasuredFunction(source, "F");
        for (const dense of [false, true]) {
            const small = await fn.invoke(input(12, dense));
            const large = await fn.invoke(input(48, dense));
            assert.equal(small.status, "returned", source);
            assert.equal(large.status, "returned", source);
            const ratio = large.steps / small.steps;
            assert.ok(dense ? ratio > 10 && ratio < 17 : ratio > 2.5 && ratio < 5, source);
        }
    }
    // Sin el recorte, un peso negativo lleva el ciclo fuera de la tabla, y ahí
    // se detiene el programa: alejar más ese peso ya no cuesta más.
    const raw = await compileMeasuredFunction(band, "F");
    const runs = [await raw.invoke([[-100], [1], 4]), await raw.invoke([[-1000], [1], 4])];
    assert.deepEqual(runs.map(run => run.status), ["error", "error"]);
    assert.equal(runs[0].error.message, "El índice de «T» debe ser un número entero mayor o igual que cero, y es -1.");
    assert.equal(runs[0].steps, runs[1].steps);
});
