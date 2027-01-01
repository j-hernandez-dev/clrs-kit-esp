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
    for (const expr of ['Unir([], "")', 'Unir([Longitud(A), 1, 2], "")', "Ordenar(Copiar([1, 2, 3]))",
        "Ordenar([3, 2, 1])", "Invertir([])", "Longitud(Copiar([1, 2, 3]))", 'Unir(Agregar([1], 2), "")']) {
        exact(returns(expr), "1");
    }
    exact(returns("Unir([Unir(A, \"\")], \"\")"), "n");
    exact(returns("FALSO y Unir(A, \"\") > 0"), "1");
    const loop = "F(A[])\n    para i = 1 hasta Longitud(A)\n        escribir ";
    exact(loop + "Unir([1, 2, 3], \"\")", "n");
    exact(loop + "Unir(A, \"\")", "n^2");
});

test("dos recorridos de datos independientes no se confunden ni capturan nombres locales", () => {
    const { expression } = exact(returns("Unir(A, \"\") + Unir(B, \"\")", "A[], B[]"), "n + m");
    assert.match(expression, /Longitud\(A\) \+ Longitud\(B\)/u);
    exact("F(A[], B[])\n    para i = 1 hasta Longitud(A)\n        escribir Unir(B, \"\")", "n m");
    exact(returns("Unir(A, \"\")", "A[], n"), "m");
    exact("F(A[])\n    n = Longitud(A)\n    B = Copiar(A)\n    retornar Unir(B, \"\")", "n");
    const copy = exact(returns("Unir(Copiar(A), \"\")"), "n");
    assert.equal(copy.expression.match(/Longitud\(A\)/gu).length, 2);
});

test("Copiar recorre los elementos de todos los niveles", async () => {
    exact(returns("Copiar([[1, 2], [3]])"), "1");
    exact(returns("Copiar([[1], A])"), "n");
    exact("F(A[], B[])\n    M = [A, B]\n    retornar Copiar(M)", "n + m");
    exact(returns("Copiar(M[0])", "M[][]"), "n");
    // Una fila que está en varias posiciones se copia una sola vez: el total no es siempre exacto.
    const matrix = analyze(returns("Copiar(M)", "M[][]"));
    for (const claim of [matrix.best, matrix.worst]) {
        assert.deepEqual([claim.outcome, claim.notation], ["upper-bound", "O(n + m)"]);
    }
    // Una fila que se agrega puede medir cualquier cosa.
    const growing = analyze("F(A[])\n    M = []\n    para i = 1 hasta Longitud(A)\n        Agregar(M, A)\n        B = Copiar(M)");
    assert.equal(growing.worst.outcome, "unknown");

    const { invoke } = await compileMeasuredFunction(returns("Copiar(M)", "M[][]"), "F");
    const row = [1, 2, 3, 4];
    assert.equal((await invoke([[[1], [2, 3], []]])).librarySteps, 3 + 3);
    assert.equal((await invoke([[row, row, row]])).librarySteps, 3 + 4);
});

test("los argumentos literales y las copias conservan su medida al atravesar otra función", () => {
    const start = "G(X[])\n    retornar Unir(X, \"\")\nF(A[])\n    ";
    exact(start + "retornar G([1, 2, 3])", "1");
    exact(start + "B = [1, 2]\n    retornar G(B)", "1");
    exact(start + "retornar G(Copiar(A))", "n");
    exact(start + "B = Copiar(A)\n    retornar G(B)", "n");
});

test("una copia no se alarga con el original; un alias sí comparte su medida", () => {
    const program = expr => "F(A[])\n    B = " + expr +
        "\n    n = Longitud(A)\n    A[n * n - 1] = 0\n    retornar Unir(B, \"\")";
    exact(program("Copiar(A)"), "n");
    exact(program("A"), "n^2");
    exact("F(A[])\n    B = [1]\n    Agregar(B, 2)\n    retornar Unir(B, \"\")", "1");
    const growing = analyze("F(A[])\n    B = []\n    para i = 1 hasta Longitud(A)\n" +
        "        Agregar(B, i)\n        escribir Unir(B, \"\")");
    assert.notEqual(growing.worst.outcome, "exact");
    const rebound = analyze("F(A[])\n    B = [1]\n    para i = 1 hasta Longitud(A)\n" +
        "        escribir Unir(B, \"\")\n        B = A");
    assert.notEqual(rebound.worst.outcome, "exact");
});

test("el ancho de una fila no se sustituye por la longitud exterior de la matriz", () => {
    const fixed = "F(i)\n    M = [[1, 2, 3], [4, 5, 6]]\n    retornar Unir(M[i], \"\")";
    assert.match(exact(fixed, "1").expression, /\+ 3$/u);
    const mixed = "F(A[], i)\n    M = [A, [1, 2, 3]]\n    ";
    exact(mixed + "retornar Unir(M[1], \"\")", "1");
    assert.equal(analyze(mixed + "retornar Unir(M[i], \"\")").worst.outcome, "unknown");
    assert.equal(analyze(mixed + "B = M[1]\n    Agregar(B, i)\n    retornar Unir(M[1], \"\")").worst.outcome, "unknown");
});

test("los testigos de búsqueda distinguen acierto inmediato de ausencia y requieren un arreglo estable", () => {
    for (const name of ["IndiceDe", "Contiene"]) {
        exact(returns(name + "(A, x)", "A[], x"), "1", "n");
        exact(returns(name + "(A, 42)"), "1", "n");
        exact(returns(name + "([1, 2], x)", "x"), "1");
        const touched = analyze("F(A[])\n    B = A\n    B[0] = 42\n    retornar " + name + "(A, 42)");
        assert.notEqual(touched.worst.outcome, "exact");
    }
});

test("splice depende del sufijo desplazado y el ordenamiento adaptativo conserva una cota", () => {
    for (const expr of ["Insertar(A, Longitud(A), 4)", "Eliminar(A, Longitud(A) - 1)", "Insertar(A, -1, 4)"]) {
        exact(returns(expr), "1");
    }
    exact(returns("Eliminar(A, 0)"), "n");
    exact(returns("Insertar(A, 1, 4)"), "n");
    const variable = analyze(returns("Eliminar(A, i)", "A[], i"));
    assert.equal(variable.worst.outcome, "upper-bound");
    for (const expr of ["Ordenar(A)", "Ordenar(Copiar(A))"]) {
        const result = analyze(returns(expr));
        assert.equal(result.worst.notation, "O(n log n)");
        assert.notEqual(result.best.outcome, "exact");
    }
});

test("texto, patrones y archivos usan el argumento pertinente; un nombre de archivo no mide sus bytes", () => {
    for (const expr of ['AMayusculas("a\\nb")', 'EmpiezaCon(s, "abc")', 'TerminaCon(s, "")',
        'Subcadena(s, 0, 3)', 'Subcadena(s, -3, -1)', 'AnexarTexto(s, "abc")', 'SobrescribirArchivo(s, "abc")',
        'EscribirBytes(s, [1, 2])', 'UltimaModificacion(s)']) {
        exact(returns(expr, "s"), "1");
    }
    const slice = exact(returns('Subcadena("abcdef", -4, 20)', ""), "1");
    assert.match(slice.expression, /\+ 4$/u);
    for (const expr of ["AMinusculas(s)", "Subcadena(s, 1, Longitud(s))", "Subcadena(s, 0, -1)"]) {
        exact(returns(expr, "s"), "n");
    }
    for (const name of ["EmpiezaCon", "TerminaCon", "AnexarTexto", "SobrescribirArchivo", "EscribirBytes"]) {
        const { expression } = exact(returns(name + "(ruta, texto)", "ruta, texto"), "n");
        assert.match(expression, /Longitud\(texto\)/u);
        assert.doesNotMatch(expression, /Longitud\(ruta\)/u);
    }
    assert.equal(analyze(returns("Subcadena(s, i, j)", "s, i, j")).worst.outcome, "upper-bound");
    for (const expr of ['LeerArchivo("x")', 'LeerBytes("x")', 'CopiarArchivo("x", "y")', 'MoverArchivo("x", "y")', 'Ordenar(LeerBytes("x"))']) {
        assert.equal(analyze(returns(expr, "")).worst.outcome, "unknown", expr);
    }
    exact('F(n)\n    para i = 1 hasta n\n        SobrescribirArchivo("a", Repetir("x", i))', "n^2");
    // Cuánto espera un ciclo a que otro programa cambie un archivo no se sabe.
    assert.equal(analyze('F(s)\n    t = UltimaModificacion(s)\n    mientras UltimaModificacion(s) == t\n        t = t').worst.outcome, "unknown");
});

test("el medidor independiente confirma el recorrido de las funciones que miran todo el arreglo o la cadena", async () => {
    for (const [expression, expected] of [
        ['Unir(A, "-")', "1-3-3-5"], ["Copiar(A)", [1, 3, 3, 5]], ["Invertir(A)", [5, 3, 3, 1]],
        ["DecodificarUTF8(A)", "\u0001\u0003\u0003\u0005"]
    ]) {
        const source = returns(expression);
        exact(source, "n");
        const compiled = await compileMeasuredFunction(source, "F");
        const measured = await compiled.invoke([[1, 3, 3, 5]]);
        assert.equal(measured.status, "returned", expression);
        assert.deepEqual(measured.value, expected, expression);
        assert.equal(measured.librarySteps, 4, expression);
    }
    for (const [expression, expected] of [['LeerEnteroEnBase(s, 2)', 5], ["CodificarUTF8(s)", [48, 49, 48, 49]]]) {
        const source = returns(expression, "s");
        exact(source, "n");
        const compiled = await compileMeasuredFunction(source, "F");
        const measured = await compiled.invoke(["0101"]);
        assert.deepEqual([measured.value, measured.librarySteps], [expected, 4], expression);
    }
    for (const expression of ["Techo(n)", "Arcotangente2(n, 1)", "TipoDe(n)", "EsEntero(n)", "CaracterDeCodigo(n)", "ACadenaEnBase(n, 2)"]) {
        exact(returns(expression, "n"), "1");
    }
});

test("lo que cuesta escribir una cadena depende de lo que mide el resultado", async () => {
    exact(returns("Comparar(s, t)", "s, t"), "n + m");
    exact(returns('Comparar(s, "abc")', "s"), "n");
    exact(returns('Comparar("a", "bc")', ""), "1");
    exact(returns("Repetir(s, n)", "s, n"), "n m");
    exact(returns("Repetir(s, 5)", "s"), "n");
    exact(returns('Repetir("-", 5)', ""), "1");
    exact(returns('RellenarInicio(s, n, "0")', "s, n"), "n + m");
    exact(returns('RellenarFin(s, 8, "0")', "s"), "n");
    exact(returns("Formatear(n, 2)", "n"), "1");
    // La cantidad es lo que vale en ese momento, y la longitud pasa a la siguiente función.
    exact("F(n)\n    para i = 1 hasta n\n        escribir Repetir(\" \", n - i) + Repetir(\"*\", 2 * i - 1)", "n^2");
    exact("F(s, n)\n    k = n * n\n    retornar AMayusculas(Repetir(s, k))", "n^2 m");
    exact("F(n)\n    k = n\n    s = Repetir(\"a\", k)\n    k = 1\n    retornar Recortar(s)", "n");
    assert.equal(analyze(returns("Repetir(s, A[0])", "s, A[]")).worst.outcome, "unknown");

    for (const [expression, expected, steps] of [
        ["Comparar(s, \"abcd\")", -1, 6], ["Repetir(s, 3)", "ababab", 6], ["Repetir(s, 0)", "", 0],
        ["RellenarInicio(s, 5, \"-\")", "---ab", 5], ["RellenarFin(s, 1, \"-\")", "ab", 2], ["Lineas(s)", ["ab"], 2],
        ["RecortarInicio(s)", "ab", 2], ["RecortarFin(s)", "ab", 2], ["ReemplazarPrimero(s, \"a\", \"xyz\")", "xyzb", 2]
    ]) {
        const compiled = await compileMeasuredFunction(returns(expression, "s"), "F");
        const measured = await compiled.invoke(["ab"]);
        assert.deepEqual([measured.value, measured.librarySteps], [expected, steps], expression);
    }
});
