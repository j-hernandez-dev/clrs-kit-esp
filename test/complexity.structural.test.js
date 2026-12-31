import test from "node:test";
import assert from "node:assert/strict";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

const scan = `F(M[][])
    s = 0
    para i = 0 hasta Longitud(M) - 1
        para j = 0 hasta Longitud(M[i]) - 1
            s = s + M[i][j]
    retornar s`;

const reduce = `F(M[][])
    s = 0
    para i = 0 hasta Longitud(M) - 1
        s = s + Longitud(Copiar(M[i]))
    retornar s`;

function analyze(source) {
    const { report, summary, termination } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const { scenarios } = summary.functions.find(fn => fn.name === "F");
    return { report, termination, ...scenarios, expression: report.statementsCost.at(-1).expression };
}

function tight(source, expected) {
    const result = analyze(source);
    for (const scenario of [result.best, result.worst]) {
        assert.equal(scenario.outcome, "exact", source);
        assert.equal(scenario.notation, "O(" + expected + ")", source);
        assert.deepEqual(scenario.conditions, []);
    }
    return result;
}

test("el costo de una matriz irregular distingue filas y celdas sin presuponer un cuadrado", () => {
    for (const source of [scan, reduce, scan.replace("s = s + M[i][j]", "M[i][j] = 0"),
        scan.replace("para j", "fila = M[i]\n        para j").replace("Longitud(M[i])", "Longitud(fila)"),
        scan.replace("s = 0", "n = Longitud(M)\n    s = 0").replace("hasta Longitud(M)", "hasta n"),
        scan.replace("para j", "k = Longitud(M[i])\n        para j").replace("hasta Longitud(M[i])", "hasta k"),
        reduce.replace("s = 0", "B = Copiar(M)\n    s = 0").replace("Longitud(Copiar(M[i]))", "Longitud(Copiar(B[i]))")
    ]) {
        const { termination, expression } = tight(source, "n + m");
        assert.equal(termination, "terminates");
        assert.match(expression, /Longitud\(M\)/u);
        assert.match(expression, /celdas\(M\)/u);
        assert.doesNotMatch(expression, /Longitud\((?:fila\)|\w+\[)/u);
    }
});

test("el cierre exige visitar todas las filas una vez, no un sentido ni un origen textual", () => {
    const reverse = scan.replace("0 hasta Longitud(M) - 1", "Longitud(M) - 1 bajahasta 0");
    const shifted = scan.replace("0 hasta Longitud(M) - 1", "1 hasta Longitud(M)").replaceAll("M[i]", "M[i - 1]");
    const loop = scan.replace("para i = 0 hasta Longitud(M) - 1", "i = 0\n    mientras i < Longitud(M)")
        .replace("    retornar", "        i = i + 1\n    retornar");
    for (const source of [reverse, shifted, loop]) tight(source, "n + m");
    for (const partial of [scan.replace("i = 0", "i = 1"), scan.replace("Longitud(M) - 1", "Longitud(M) - 2"),
        loop.replace("i + 1", "i + 2"), reverse.replace("bajahasta 0", "bajahasta 1"),
        scan.replace("M[][]", "M[][], B[][]").replace("Longitud(M[i])", "Longitud(B[i])")]) {
        const { expression, worst, report } = analyze(partial);
        assert.doesNotMatch(expression, /celdas\(/u);
        assert.equal(worst.outcome, "unknown", partial);
        const outer = presentCostLines(report).find(line => line.line === (partial.includes("mientras") ? 4 : 3));
        assert.equal(outer.kind, "unknown", partial);
    }
});

test("una fila fija aporta un ancho propio, no el total de celdas", () => {
    const { expression, report } = tight(scan.replace("Longitud(M[i])", "Longitud(M[0])"), "n m");
    assert.match(expression, /Longitud\(M\[0\]\)/u);
    assert.doesNotMatch(expression, /celdas\(/u);
    assert.match(presentCostLines(report)[0].hover, /m = longitud de M\[0\]/u);
    tight("F(M[][])\n    retornar Longitud(Copiar(M[0])) + Longitud(Copiar(M[1]))", "n + m");
});

test("se propagan longitud de copias y formas literales con anchos uniformes o diferentes", () => {
    const local = (params, data) => scan.replace("M[][]", params).replace("s = 0", "M = " + data + "\n    s = 0");
    tight(local("", "[[1,2],[3,4]]"), "1");
    tight(local("", "[[1],[],[2,3]]"), "1");
    tight(local("A[]", "[A, A]"), "n");
    tight(local("A[], B[]", "[A, B]"), "n + m");
    const outside = analyze("F()\n    M = [[1], [2]]\n    retornar Longitud(Copiar(M[9]))");
    assert.equal(outside.worst.outcome, "unknown");
    for (const value of ["A", "Copiar(A)"]) {
        const { expression } = tight("F(A[])\n    B = " + value +
            "\n    para i = 0 hasta Longitud(B) - 1\n        escribir i", "n");
        assert.doesNotMatch(expression, /Longitud\(B\)/u);
    }
});

test("no se inventa la forma ante crecimiento, sustitución de fila o escape por alias", () => {
    const work = "s = s + M[i][j]";
    for (const source of [
        scan.replace(work, "Agregar(M[i], j)"),
        scan.replace(work, "M[i][j + 1] = 0"),
        scan.replace("s = 0", "M[0] = [1, 2]\n    s = 0"),
        scan.replace("s = 0", "B = Copiar(M)\n    Agregar(B[0], 1)\n    s = 0"),
        scan.replace("para j", "B = M[i]\n        Agregar(B, i)\n        para j"),
        "G(A[])\n    Agregar(A, 1)\n\n" + scan.replace("s = 0", "G(M[0])\n    s = 0")
    ]) {
        const { expression, worst } = analyze(source);
        assert.doesNotMatch(expression, /celdas\(/u);
        assert.notEqual(worst.outcome, "exact", source);
    }
});

test("no se sustituye la suma de cuadrados de anchos por el total ni se fuerza una salida temprana", () => {
    const nonlinear = analyze(scan.replace("s + M[i][j]", "s + Longitud(Copiar(M[i]))"));
    assert.equal(nonlinear.worst.outcome, "unknown");
    assert.doesNotMatch(nonlinear.expression, /celdas\(/u);
    assert.match(presentCostLines(nonlinear.report)[0].hover, /Pendiente/u);
    const stop = analyze(scan.replace("s = s + M[i][j]", "retornar 1"));
    assert.doesNotMatch(stop.expression, /celdas\(/u);
});

test("informe y decoraciones comparten las medidas; el ancho local no escapa al orden global", () => {
    const { report } = tight(scan, "n + m");
    const lines = presentCostLines(report);
    const explanation = "Medidas: n = cantidad de filas de M; m = total de celdas de M.";
    assert.ok(new ComplexityReportBuilder().build(report).functions[0].evidence.includes(explanation));
    assert.equal(lines[0].text, "Θ(n + m)");
    assert.ok(lines[0].hover.includes(explanation));
    assert.equal(lines[3].text, "Θ(Longitud(M[i]))");
    assert.doesNotMatch(lines[0].hover, /Pendiente/u);
    const reserved = tight(reduce.replace("M[][]", "M[][], n, m"), "k + l");
    assert.match(presentCostLines(reserved.report)[0].hover, /k = cantidad de filas de M; l = total de celdas de M/u);
});

test("medición independiente: cambiar sólo filas o sólo celdas y redistribuir anchos", async () => {
    const compiled = await compileMeasuredFunction(scan, "F");
    for (const data of [[], [[], []], [[1,2,3], [], [4]], [[1], [2], [3,4]],
        [[1], [2], [3], [4]], [[1,2], [3,4]], [[1,2,3,4,5], [6,7,8,9,10]]]) {
        const cells = data.flat();
        const result = await compiled.invoke([data]);
        assert.equal(result.status, "returned");
        assert.equal(result.value, cells.reduce((a, b) => a + b, 0));
        assert.equal(result.steps, 4 + 4 * data.length + 3 * cells.length);
    }
});
