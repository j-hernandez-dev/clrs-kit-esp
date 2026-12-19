import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

function analyze(source) {
    const { summary, report } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const target = summary.functions.find(fn => fn.name === "F");
    return { ...target.scenarios, expression: report.statementsCost.at(-1).expression };
}

function exact(source, best, worst = best) {
    const result = analyze(source);
    for (const [claim, expected] of [[result.best, best], [result.worst, worst]]) {
        assert.equal(claim.outcome, "exact", source);
        assert.equal(claim.notation, "O(" + expected + ")", source);
    }
    return result;
}

const returns = (expression, params = "A[]") => "F(" + params + ")\n    retornar " + expression;

test("la longitud exterior de un literal es fija, incluso si los valores dependen de la entrada", () => {
    for (const expr of ["SUM([])", "SUM([LONG(A), 1, 2])", "COPIA([[1], A])", "MED([1, 2, 3])",
        "ORDENA([3, 2, 1])", "INVER([])", "SUM(COPIA([1, 2, 3]))", "SUM(AGREGA([1], 2))"]) {
        exact(returns(expr), "1");
    }
    exact(returns("SUM([SUM(A)])"), "n");
    exact(returns("FALSO y SUM(A) > 0"), "1");
    const loop = "F(A[])\n    para i = 1 hasta LONG(A)\n        escribir ";
    exact(loop + "SUM([1, 2, 3])", "n");
    exact(loop + "SUM(A)", "n^2");
});

test("dos recorridos de datos independientes no se confunden ni capturan nombres locales", () => {
    const { expression } = exact(returns("SUM(A) + SUM(B)", "A[], B[]"), "n + m");
    assert.match(expression, /LONG\(A\) \+ LONG\(B\)/u);
    exact("F(A[], B[])\n    para i = 1 hasta LONG(A)\n        escribir SUM(B)", "n m");
    exact(returns("SUM(A)", "A[], n"), "m");
    exact("F(A[])\n    n = LONG(A)\n    B = COPIA(A)\n    retornar SUM(B)", "n");
    const copy = exact(returns("SUM(COPIA(A))"), "n");
    assert.equal(copy.expression.match(/LONG\(A\)/gu).length, 2);
});

test("los argumentos literales y las copias conservan su medida al atravesar otra función", () => {
    const start = "G(X[])\n    retornar SUM(X)\nF(A[])\n    ";
    exact(start + "retornar G([1, 2, 3])", "1");
    exact(start + "B = [1, 2]\n    retornar G(B)", "1");
    exact(start + "retornar G(COPIA(A))", "n");
    exact(start + "B = COPIA(A)\n    retornar G(B)", "n");
});

test("una copia no se alarga con el original; un alias sí comparte su medida", () => {
    const program = expr => "F(A[])\n    B = " + expr +
        "\n    n = LONG(A)\n    A[n * n - 1] = 0\n    retornar SUM(B)";
    exact(program("COPIA(A)"), "n");
    exact(program("A"), "n^2");
    exact("F(A[])\n    B = [1]\n    AGREGA(B, 2)\n    retornar SUM(B)", "1");
    const growing = analyze("F(A[])\n    B = []\n    para i = 1 hasta LONG(A)\n" +
        "        AGREGA(B, i)\n        escribir SUM(B)");
    assert.notEqual(growing.worst.outcome, "exact");
    const rebound = analyze("F(A[])\n    B = [1]\n    para i = 1 hasta LONG(A)\n" +
        "        escribir SUM(B)\n        B = A");
    assert.notEqual(rebound.worst.outcome, "exact");
});

test("el ancho de una fila no se sustituye por la longitud exterior de la matriz", () => {
    const fixed = "F(i)\n    M = [[1, 2, 3], [4, 5, 6]]\n    retornar SUM(M[i])";
    assert.match(exact(fixed, "1").expression, /\+ 3$/u);
    const mixed = "F(A[], i)\n    M = [A, [1, 2, 3]]\n    ";
    exact(mixed + "retornar SUM(M[1])", "1");
    assert.equal(analyze(mixed + "retornar SUM(M[i])").worst.outcome, "unknown");
    assert.equal(analyze(mixed + "B = M[1]\n    AGREGA(B, i)\n    retornar SUM(M[1])").worst.outcome, "unknown");
});

test("los testigos de búsqueda distinguen acierto inmediato de ausencia y requieren un arreglo estable", () => {
    for (const name of ["INDICE", "CONT"]) {
        exact(returns(name + "(A, x)", "A[], x"), "1", "n");
        exact(returns(name + "(A, 42)"), "1", "n");
        exact(returns(name + "([1, 2], x)", "x"), "1");
        const touched = analyze("F(A[])\n    B = A\n    B[0] = 42\n    retornar " + name + "(A, 42)");
        assert.notEqual(touched.worst.outcome, "exact");
    }
});

test("splice depende del sufijo desplazado y el ordenamiento adaptativo conserva una cota", () => {
    for (const expr of ["INSER(A, LONG(A), 4)", "ELIM(A, LONG(A) - 1)", "INSER(A, -1, 4)"]) {
        exact(returns(expr), "1");
    }
    exact(returns("ELIM(A, 0)"), "n");
    exact(returns("INSER(A, 1, 4)"), "n");
    const variable = analyze(returns("ELIM(A, i)", "A[], i"));
    assert.equal(variable.worst.outcome, "upper-bound");
    for (const expr of ["ORDENA(A)", "MED(A)"]) {
        const result = analyze(returns(expr));
        assert.equal(result.worst.notation, "O(n log n)");
        assert.notEqual(result.best.outcome, "exact");
    }
});

test("texto, patrones y archivos usan el argumento pertinente; un nombre de archivo no mide sus bytes", () => {
    for (const expr of ['MAYUS("a\\nb")', 'EMP_CON(s, "abc")', 'TERM_CON(s, "")',
        'SUBCAD(s, 0, 3)', 'SUBCAD(s, -3, -1)', 'ESCRIBIR_ARCHIVO(s, "abc")']) {
        exact(returns(expr, "s"), "1");
    }
    const slice = exact(returns('SUBCAD("abcdef", -4, 20)', ""), "1");
    assert.match(slice.expression, /\+ 4$/u);
    for (const expr of ["MINUS(s)", "SUBCAD(s, 1, LONG(s))", "SUBCAD(s, 0, -1)"]) {
        exact(returns(expr, "s"), "n");
    }
    for (const name of ["EMP_CON", "TERM_CON", "ESCRIBIR_ARCHIVO"]) {
        const { expression } = exact(returns(name + "(ruta, texto)", "ruta, texto"), "n");
        assert.match(expression, /LONG\(texto\)/u);
        assert.doesNotMatch(expression, /LONG\(ruta\)/u);
    }
    assert.equal(analyze(returns("SUBCAD(s, i, j)", "s, i, j")).worst.outcome, "upper-bound");
    assert.equal(analyze(returns('LEER_ARCHIVO("x")', "")).worst.outcome, "unknown");
});

test("SUM, PROM y VAR se ejecutan y el medidor independiente confirma sus recorridos", async () => {
    for (const [name, expected, scans] of [["SUM", 12, 1], ["PROM", 3, 1], ["VAR", 2, 2]]) {
        const source = returns(name + "(A)");
        exact(source, "n");
        const compiled = await compileMeasuredFunction(source, "F");
        const measured = await compiled.invoke([[1, 3, 3, 5]]);
        assert.equal(measured.status, "returned", name);
        assert.equal(measured.value, expected, name);
        assert.equal(measured.librarySteps, 4 * scans, name);
    }
});
