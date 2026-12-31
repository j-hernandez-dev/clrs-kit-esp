import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";
import { withoutInternalMark } from "../src/complex/algebra/InternalNameMark.js";

const work = `TRABAJO(n, k)
    si k > 0
        para i = 1 hasta n
            escribir i`;
const wrapper = `INTERMEDIO(n, k)
    TRABAJO(n, k)`;
const choose = `ELEGIR(k, n)
    si k == 0
        retornar 1
    retornar n`;
const loop = `    para i = 1 hasta m
        escribir i`;

function analyze(source) {
    const { report, summary } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    return { report, ...summary.functions.find(fn => fn.name === "F").scenarios };
}

function tight(source, order) {
    const { report, best, worst } = analyze(source);
    for (const result of [best, worst]) {
        assert.equal(result.outcome, "exact", source);
        assert.equal(result.notation, "O(" + order + ")", source);
        assert.deepEqual(result.conditions, []);
    }
    return report;
}

test("instancia el costo por llamada directa y transitiva, sin contaminar la caché", () => {
    for (const [selector, expected] of [["0", "1"], ["n - n", "1"], ["1", "n"]]) {
        tight(work + "\nF(n)\n    TRABAJO(n, " + selector + ")", expected);
        const caller = "F(n)\n    INTERMEDIO(n, " + selector + ")";
        const report = tight([work, wrapper, caller].join("\n"), expected);
        const site = report.interproceduralProvenance.traceFor("F", "worst")[0].children[0].children[0];
        assert.equal(withoutInternalMark(site.callee), "TTRABAJO");
        assert.equal(site.method, "guarded-call-path");
        assert.equal(site.notation, "O(" + expected + ")");
        assert.doesNotMatch(JSON.stringify(report), /entrySymbols|callBranches|conditionPrefix/u);
    }
    for (const flags of [[0, 1], [1, 0]]) {
        tight([work, wrapper, "F(n)", ...flags.map(k => "    INTERMEDIO(n, " + k + ")")].join("\n"), "n");
    }
});

test("la relación entre argumentos y un retorno temprano cambian el trabajo alcanzable", () => {
    const compare = work.replace("k > 0", "n < k") + "\nF(n)\n    TRABAJO(n, ";
    tight(compare + "n)", "1");
    tight(compare + "n + 1)", "n");
    tight(`TRABAJO(n, k)
    si k == 0
        retornar 1
    para i = 1 hasta n
        escribir i
F(n)
    TRABAJO(n, 0)`, "1");
    tight(work.replace("    si", "    k = 1\n    si") + "\nF(n)\n    TRABAJO(n, 0)", "n");
});

test("un selector no se vuelve una dimensión y una rama no presta sus hechos a la opuesta", () => {
    const source = work + "\nF(n, x)\n    si x < 0\n        TRABAJO(n, x)";
    tight(source, "1");
    tight(source.replace("x < 0", "x == 0"), "1");
    for (const guard of ["x < 0", "x > 0"]) {
        const both = source.replace("x < 0", guard) + "\n    sino\n        TRABAJO(n, x)";
        const { best, worst } = analyze(both);
        assert.equal(best.notation, "O(1)");
        assert.equal(worst.notation, "O(n)");
    }
});

test("los retornos se filtran simultáneamente, también entre auxiliares y con nombres cruzados", () => {
    const using = value => "F(n)\n    m = " + value + "\n" + loop;
    tight(choose + "\n" + using("ELEGIR(0, n)"), "1");
    tight(choose + "\n" + using("ELEGIR(2, n)"), "n");
    const transitive = choose + "\nPASAR(n, k)\n    retornar ELEGIR(k, n)\n";
    tight(transitive + using("PASAR(n, 0)"), "1");
    tight(transitive + using("PASAR(n, 2)"), "n");
    tight(`MAXIMO(x, z)
    si x > z
        retornar x
    retornar z
F(n)
    m = MAXIMO(n + 1, n)
    para i = 1 hasta m
        escribir i`, "n");
});

test("una igualdad de frontera necesita la restricción vigente en el llamador", () => {
    const source = `LIMITAR(x, n)
    si x < n
        retornar x
    retornar n
F(n)
    para i = 1 hasta n
        k = LIMITAR(i, n)
        para j = 1 hasta k
            escribir j`;
    tight(source, "n^2");
    tight(source.replace("x < n", "x <= n"), "n^2");
    const beyond = analyze(source.replace("i = 1 hasta n", "i = 1 hasta n + 4"));
    assert.match(beyond.report.statementsCost.at(-1).expression, /LIMITAR\(i, n\)/u);
});

test("una copia devuelta, directa o encadenada, conserva la longitud de la entrada", () => {
    const source = `COPIAR(A[])
    retornar Copiar(A)
F(A[])
    B = COPIAR(A)
    para i = 0 hasta Longitud(B) - 1
        escribir B[i]`;
    const report = tight(source, "n");
    const expression = report.statementsCost.at(-1).expression;
    assert.match(expression, /TCOPIAR\(A\)/u);
    assert.doesNotMatch(expression, /Longitud\(Copiar|Longitud\(B\)/u);
    tight(`D(A[])
    retornar Copiar(A)
B(A[])
    retornar D(A)
F(A[])
    retornar Longitud(Copiar(B(A)))`, "n");
    // Se vuelve a cobrar la copia en cada evaluación de la cabecera.
    tight(`D(A[])
    retornar Copiar(A)
F(A[])
    para i = 1 hasta Longitud(D(A))
        escribir i`, "n^2");
});

const matrix = `SUMA(A[])
    retornar Longitud(Copiar(A))
F(M[][])
    s = 0
    para i = 0 hasta Longitud(M) - 1
        s = s + SUMA(M[i])
    retornar s`;

test("la suma por filas se compone con el costo de leer o devolver la fila", () => {
    const getter = `FILA(M[][], i)
    retornar M[i]
F(M[][])
    para i = 0 hasta Longitud(M) - 1
        s = Longitud(Copiar(FILA(M, i)))`;
    for (const source of [getter, matrix]) {
        const report = tight(source, "n + m");
        assert.match(report.statementsCost.at(-1).expression, /celdas\(M\)/u);
    }
});

test("una fila modificada no autoriza celdas(M) ni una dimensión inventada para Longitud(?)", () => {
    for (const source of [
        matrix.replace("retornar Longitud(Copiar(A))", "Agregar(A, 1)\n    retornar Longitud(Copiar(A))"),
        matrix.replace("F(M[][])", "EDITAR(A[])\n    Agregar(A, 1)\nF(M[][])")
            .replace("s = 0", "EDITAR(M[0])\n    s = 0")
    ]) {
        const { report, worst } = analyze(source);
        assert.equal(worst.outcome, "unknown");
        assert.doesNotMatch(report.statementsCost.at(-1).expression, /celdas\(M\)/u);
    }
});

test("la ejecución medida separa costo por fila y por celda entre funciones", async () => {
    const compiled = await compileMeasuredFunction(matrix, "F");
    async function steps(data) {
        const output = await compiled.invoke([data]);
        assert.equal(output.status, "returned");
        assert.equal(output.value, data.flat().length);
        return output.steps;
    }
    const even = await steps([[1, 2], [3, 4]]);
    assert.equal(await steps([[], [1, 2, 3, 4]]), even);
    assert.ok(await steps([[1, 2], [3, 4], []]) > even);
    assert.ok(await steps([[1, 2, 3], [4, 5]]) > even);
});

test("los selectores lógicos y el piso constante se especializan sin borrar el redondeo", () => {
    const logical = work.replace("k > 0", "k") + "\nF(n)\n    TRABAJO(n, ";
    tight(logical + "FALSO)", "1");
    tight(logical + "VERDAD)", "n");
    tight(work + "\nF(n)\n    TRABAJO(n, Piso(1 / 2))", "1");
    tight(work + "\nF(n)\n    TRABAJO(n, Piso(3 / 2))", "n");
});

test("el rango del retorno no elimina los efectos ni el costo propio de la función", () => {
    const source = `VECINO(x)
    escribir x
    retornar x - 1
F(n)
    k = VECINO(n)
    si k < n
        para i = 1 hasta n
            escribir i`;
    const report = tight(source, "n");
    assert.equal(report.functionSemanticSummaryAnalysis.get("VECINO").transparent, false);
    assert.match(report.statementsCost.at(-1).expression, /TVECINO\(n\)/u);
    tight(`ANTERIOR(x)
    retornar x - 1
F(n)
    z = ANTERIOR(n)
    si z >= n
        para i = 1 hasta n
            escribir i`, "1");
});

test("no se considera pura una llamada con efectos por ignorar su resultado", () => {
    const { report } = analyze(`CAMBIAR(A[])
    Agregar(A, 1)
    retornar 0
MEDIR(A[])
    ignorado = CAMBIAR(A)
    retornar Longitud(A)
F(A[])
    retornar MEDIR(A)`);
    const model = report.functionSemanticSummaryAnalysis;
    const summary = model.get("MEDIR");
    assert.ok(summary.dependencies.includes("CAMBIAR"));
    assert.equal(model.isUsable(summary), false);
});
