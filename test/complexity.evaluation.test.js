import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";
import { logicalValue } from "../src/complex/ir/ExpressionEvaluation.js";

const linear = `COSTOSA(A[])
    s = 0
    para i = 1 hasta Longitud(A)
        s = s + 1
    retornar s
`;

function analyze(source) {
    const result = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const fn = result.summary.functions.find(fn => fn.name === "F");
    const flow = result.report.controlFlowAnalysis.getFunction("F");
    return { ...result, ...fn.scenarios, flow };
}

function exact(source, best, worst = best) {
    const result = analyze(source);
    for (const [claim, order] of [[result.best, best], [result.worst, worst]]) {
        assert.equal(claim.outcome, "exact", source);
        assert.equal(claim.notation, "O(" + order + ")", source);
    }
    return result;
}

test("y/o tienen tres valores de análisis y nunca consultan un operando descartado", () => {
    const fail = () => assert.fail("El lado derecho es inalcanzable");
    assert.equal(logicalValue("&&", false, fail), false);
    assert.equal(logicalValue("||", true, fail), true);
    assert.equal(logicalValue("&&", null, () => false), false);
    assert.equal(logicalValue("||", null, () => true), true);
    assert.equal(logicalValue("&&", null, () => true), null);
    assert.equal(logicalValue("||", null, () => false), null);
});

test("un resultado conocido no borra el costo del operando izquierdo ni duplica llamadas", () => {
    for (const [condition, count] of [
        ["FALSO y COSTOSA(A) > 0", 0], ["VERDAD o COSTOSA(A) > 0", 0],
        ["no (2 < 3) y COSTOSA(A) > 0", 0], ["VERDAD y COSTOSA(A) > 0", 1],
        ["COSTOSA(A) > 0 y FALSO", 1], ["COSTOSA(A) > 0 o VERDAD", 1],
        ["(COSTOSA(A) > 0 y FALSO) y COSTOSA(A) > 0", 1],
        ["(COSTOSA(A) > 0 o VERDAD) y COSTOSA(A) > 0", 2]
    ]) {
        const { flow, report } = exact(linear + "F(A[])\n    retornar " + condition, count ? "n" : "1");
        const expression = report.statementsCost.at(-1).instructions[0].expression;
        assert.equal(flow.callSites.length, count, condition);
        assert.equal(expression.match(/TCOSTOSA\(/gu)?.length ?? 0, count, condition);
    }
});

test("una bandera testigo decide el prefijo, el retorno, la salida y el argumento", () => {
    for (const operator of ["y", "o"]) {
        const guard = "bandera " + operator + " COSTOSA(A) > 0";
        for (const statement of [
            "retornar " + guard, "escribir " + guard, "x = [" + guard + "]",
            "P(" + guard + ")", "si " + guard + "\n        retornar 1\n    retornar 2",
            "si FALSO\n        retornar 0\n    sino si " + guard + "\n        retornar 1\n    retornar 2"
        ]) {
            exact(linear + "P(x)\n    escribir x\nF(A[], bandera)\n    " + statement, "1", "n");
        }
    }
});

test("las llamadas anidadas sin GUI y los índices se cobran antes del consumidor", () => {
    const { flow, report } = exact(linear + `P(x, z)
    escribir x, z
F(A[])
    P(COSTOSA(A), COSTOSA(A))`, "n");
    assert.deepEqual(flow.callSites.map(site => site.name), ["COSTOSA", "COSTOSA", "P"]);
    const expression = report.statementsCost.at(-1).instructions[0].expression;
    assert.equal(expression.match(/TCOSTOSA\(/gu).length, 2);
    for (const line of ["A[COSTOSA(A)] = 1", "leer A[COSTOSA(A)]"]) {
        const { flow, report } = exact(linear + "F(A[])\n    " + line, "n");
        const [{ node }] = flow.callSites;
        assert.equal(report.recurrenceInputAnalysis.getCall(node).node, node);
    }
});

test("se omiten ramas imposibles sin descartar las condiciones que sí se evalúan", () => {
    exact(linear + `F(A[])
    si VERDAD
        retornar 1
    retornar COSTOSA(A)`, "1");
    exact(linear + `F(A[])
    si FALSO y COSTOSA(A) > 0
        retornar COSTOSA(A)
    sino si VERDAD
        retornar 1
    sino si COSTOSA(A) > 0
        retornar COSTOSA(A)
    retornar 2`, "1");
    exact(linear + `F(A[], b)
    si b
        retornar 0
    sino si COSTOSA(A) > 0 y FALSO
        retornar 1
    retornar 2`, "1", "n");
});

test("una constante local se invalida al leer o al cambiar entre vueltas", () => {
    const start = linear + "F(A[])\n    b = FALSO\n    ";
    const end = "retornar b y COSTOSA(A) > 0";
    exact(start + end, "1");
    exact(start + "b = VERDAD\n    " + end, "n");
    const read = analyze(start + "leer b\n    " + end);
    assert.notEqual(read.best.outcome, "exact");
    assert.equal(read.worst.notation, "O(n)");
    const loop = analyze(start + `i = 0
    mientras i < Longitud(A)
        x = b y COSTOSA(A) > 0
        b = VERDAD
        i = i + 1
    retornar i`);
    assert.equal(loop.worst.notation, "O(n^2)");
});

test("cabecera, cuerpo y última evaluación del ciclo respetan el cortocircuito", () => {
    const start = linear + "F(A[], b)\n    i = 0\n    ";
    exact(start + "mientras FALSO y COSTOSA(A) > 0\n        i = COSTOSA(A)\n    retornar i", "1");
    exact(start + "mientras COSTOSA(A) > 0 y FALSO\n        i = 1\n    retornar i", "n");
    exact(start + "mientras b y (COSTOSA(A) > 0 y FALSO)\n        retornar 1\n    retornar 2", "1", "n");
    exact(start + `mientras i < Longitud(A) y (VERDAD o COSTOSA(A) > 0)
        x = b y COSTOSA(A) > 0
        i = i + 1
    retornar i`, "n", "n^2");
});

test("una llamada omitida no invalida Longitud, pero una posible sí puede alargar el ciclo", () => {
    const program = guard => `CRECE(B[])
    B[Longitud(B)] = 0
    retornar VERDAD
F(A[], b)
    local = FALSO
    i = 0
    mientras i < Longitud(A)
        x = ${guard} y CRECE(A)
        i = i + 1
    retornar i`;
    for (const guard of ["FALSO", "local", "(1 > 2)"]) {
        const { flow, termination } = exact(program(guard), "n");
        assert.equal(termination, "terminates");
        assert.ok(!flow.callSites.some(site => site.name === "CRECE"));
    }
    for (const guard of ["VERDAD", "b"]) {
        const { worst, termination } = analyze(program(guard));
        assert.equal(termination, "may-terminate");
        assert.ok(worst.unknownCodes.includes("CLRS_ITERATION_BOUND_MUTATED"));
    }
});

test("una recursión imposible no deja aristas; la condicional conserva la salida sin llamada", () => {
    for (const guard of ["FALSO", "b"]) {
        const { flow, termination } = exact("F(n)\n    b = FALSO\n    retornar " + guard + " y F(n)", "1");
        assert.deepEqual(flow.callSites, []);
        assert.equal(termination, "not-applicable");
    }
    for (const guard of ["n > 0 y", "n <= 0 o"]) {
        const { termination, flow } = exact("F(n)\n    retornar " + guard + " F(n - 1)", "n");
        assert.equal(termination, "terminates");
        assert.ok(flow.exits.some(exit => exit.calls.length === 0));
    }
    const optional = analyze(`F(n, b)
    si n <= 0
        retornar VERDAD
    retornar b y F(n - 1, b)`);
    assert.notEqual(optional.best.outcome, "exact");
    assert.equal(optional.worst.notation, "O(n)");
    assert.notEqual(analyze("F(n)\n    retornar F(n) y FALSO").termination, "terminates");
});

test("el JavaScript real conserva los efectos y el orden de los argumentos", async () => {
    const compiled = await compileMeasuredFunction(`MARCA(A[], x)
    A[0] = 10 * A[0] + x
    retornar VERDAD
P(a, b)
    retornar a y b
F(A[], bandera)
    x = FALSO y MARCA(A, 9)
    x = VERDAD o MARCA(A, 8)
    x = MARCA(A, 1) y FALSO
    x = P(bandera y MARCA(A, 2), MARCA(A, 3))
    retornar A[0]`, "F");
    for (const [flag, expected] of [[true, 123], [false, 13]]) {
        const execution = await compiled.invoke([[0], flag]);
        assert.equal(execution.status, "returned");
        assert.equal(execution.value, expected);
    }
});
