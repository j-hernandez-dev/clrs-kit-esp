import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";

function fixture({
    setup = [], bound = "Longitud(A)", body = ["B[n * n - 1] = 0"], helper = [],
    header = "mientras i < " + bound, after = [], step = ["i = i + 1"]
} = {}) {
    return [
        ...helper, "F(A[])", "    n = Longitud(A)", "    B = A",
        ...setup.map(s => "    " + s), "    i = 0", "    " + header,
        ...[...body, ...step].map(s => "        " + s),
        ...after.map(s => "    " + s), "    retornar i"
    ].join("\n");
}

function analyze(source) {
    const result = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const scenarios = result.summary.functions.find(fn => fn.name === "F").scenarios;
    return { ...result, ...scenarios, loops: result.report.iterationAnalysis.all() };
}

function exact(source, order) {
    const result = analyze(source);
    assert.equal(result.termination, "terminates", source);
    for (const claim of [result.best, result.worst]) {
        assert.equal(claim.outcome, "exact", source);
        assert.equal(claim.notation, "O(" + order + ")", source);
        assert.ok(!claim.unknownCodes.includes("CLRS_ITERATION_BOUND_MUTATED"));
    }
    return result;
}

function unstable(source) {
    const result = analyze(source);
    assert.equal(result.termination, "may-terminate", source);
    assert.equal(result.worst.notation, "O(?)", source);
    assert.ok(result.worst.unknownCodes.includes("CLRS_ITERATION_BOUND_MUTATED"), source);
    assert.ok(result.loops.some(loop => !loop.termination.guaranteed && loop.termination.evidence.length));
}

test("una extensión fija actualiza conteo, trayectoria, invariante y costo del ciclo real", () => {
    const { loops: [loop], report } = exact(fixture(), "n^2");
    const block = report.statementsCost[0].instructions.find(item => item.type === "WhileBlock");
    assert.equal(block.iterationAnalysis, loop);
    assert.equal(block.instructions[0].iterationAnalysis, loop);
    assert.equal(loop.termination.transition, loop.transition);
    assert.equal(loop.termination.invariants, loop.invariants);
    assert.equal(loop.trajectory.magnitudeBound.kind, "maximum");
    assert.deepEqual(loop.termination.rankingFunction, loop.iterations);
    assert.match(loop.termination.evidence.join(" "), /primera vuelta/u);
});

test("la estabilización se obtiene de los índices, no del nombre, exponente o forma del ciclo", () => {
    exact(fixture({ setup: ["lim = n * n", "C = B"], body: ["C[lim - 1] = i"] }), "n^2");
    exact(fixture({ header: "mientras Longitud(B) > i", body: ["A[n ^ 3 - 1] = 1"] }), "n^3");
    exact(fixture({ header: "para i = 0 hasta Longitud(A) - 1", step: [] }), "n^2");
    exact(fixture({ body: ["B[n * n - 1] = 0", "A[2 * n - 1] = i"] }), "n^2");
    exact(fixture({ body: ["B[2 * n - 1] = 0"] }), "n");
});

test("una medida capturada se distingue de una consulta nueva y de una captura posterior", () => {
    const setup = ["B[n * n - 1] = 0", "m = Longitud(A)"];
    const body = ["escribir i"];
    exact(fixture({ bound: "n" }), "n");
    exact(fixture({ setup, body, bound: "n" }), "n");
    exact(fixture({ setup, body }), "n^2");
    exact(fixture({ setup, body, bound: "m" }), "n^2");
    // Copiar tiene un costo propio. El hecho que debe mantenerse es la
    // estabilidad de la guarda, independientemente del costo del llamado.
    const copy = fixture({ setup: ["B = Copiar(A)"] });
    const [loop] = analyze(copy).loops;
    assert.equal(loop.termination.guaranteed, true);
    assert.equal(loop.code, null);
    assert.equal(loop.transition.bound.name, "Longitud");
    exact(copy.replace(/\bn\b/gu, "largo"), "n");
    exact(fixture({ setup: ["B = []"] }), "n");
});

test("el índice de un auxiliar incondicional se instancia en cada llamada", async () => {
    const helper = [
        "PON(X[], k)", "    Y = X", "    Y[k] = 1",
        "ENVIA(U[], p)", "    PON(U, p * p - 1)"
    ];
    const source = fixture({ helper, body: ["ENVIA(B, n)"] });
    exact(source, "n^2");
    const compiled = await compileMeasuredFunction(source, "F");
    for (const size of [0, 1, 3, 8, 17]) {
        const result = await compiled.invoke([Array(size).fill(0)]);
        assert.equal(result.status, "returned");
        assert.equal(result.value, size ** 2);
    }
    unstable(fixture({ helper, body: ["PON(B, i + 1)"] }));
    unstable(fixture({
        helper: ["PON(X[], k)", "    si X[0] > 0", "        X[k] = 0"],
        body: ["PON(B, n * n - 1)"]
    }));
});

test("una llamada sobre la fila compartida de una matriz no se confunde con otra fila", () => {
    const setup = ["M = [A, []]"];
    const helper = ["PON(M[][], k)", "    M[0][k] = 0"];
    const body = ["PON(M, n * n - 1)"];
    exact(fixture({ setup, body: ["M[0][n*n-1] = 1"] }), "n^2");
    exact(fixture({ setup, helper, body }), "n^2");
    exact(fixture({ setup, helper: [helper[0], "    M[1][k] = 0"], body }), "n");
    unstable(fixture({ setup, helper, body: ["PON(M, i + 1)"] }));
    unstable(fixture({
        setup, helper: [...helper, "OTRA(X[][], k)", "    PON(X, k)"],
        body: ["OTRA(M, Longitud(A))"]
    }));
});

test("crecimiento recurrente, efectos mixtos e incertidumbre no justifican una cota fija", () => {
    for (const body of [
        ["B[Longitud(A)] = i"], ["B[Longitud(B) * Longitud(B) - 1] = i"], ["B[n*n-1] = i", "n = n + 1"],
        ["Agregar(B, 0)"], ["B[n*n-1] = 0", "Agregar(B, 0)"], ["Eliminar(B, 0)"], ["Insertar(B, 0, 1)"],
        ["si A[0] > 0", "    B[n*n-1] = i"], ["leer B[i]"]
    ]) unstable(fixture({ body }));
    unstable(fixture({ setup: ["si A[0] > 0", "    B = []"] }));
});

test("un ciclo anidado no hereda la longitud anterior a una escritura en otra vuelta", () => {
    const inner = ["para j = 0 hasta Longitud(A) - 1", "    escribir j"];
    const write = "B[n*n-1] = 0";
    exact(fixture({ body: [write, ...inner] }), "n^4");
    unstable(fixture({ body: [...inner, write] }));
});

test("la poscondición actualiza el contador y los alias, pero no la captura anterior", () => {
    for (const bound of ["i", "Longitud(A)", "Longitud(B)", "n"]) {
        const after = ["j = 0", "mientras j < " + bound, "    j = j + 1"];
        const [first, next] = exact(fixture({ after }), "n^2").loops;
        if (bound === "n") assert.equal(next.transition.bound.name, "Longitud");
        else assert.deepEqual(next.iterations, first.iterations, bound);
    }
    unstable(fixture({ setup: ["si A[0] > 0", "    B[n*n-1] = 0"], body: ["escribir i"] }));
});

test("un recorrido descendente conserva la longitud sólo si cada vuelta preserva la cota", () => {
    // Semilla 175: la escritura en el índice descendente ya está en rango.
    const setup = [
        "para k = Longitud(A) - 1 bajahasta 1",
        "    si A[k] > A[0]",
        "        t = A[k]",
        "        A[k] = A[0]",
        "        A[0] = t"
    ];
    const body = ["A[i] = i"];
    exact(fixture({ setup, body }), "n");
    // Si cada vuelta inserta un elemento, al final mide uno más por vuelta.
    exact(fixture({ setup: [setup[0], "    Agregar(B, k)"], body }), "n");
    // En cambio, si sólo lo insertan algunas, la longitud inicial no puede
    // reutilizarse sin justificar el efecto en la medida.
    unstable(fixture({ setup: [setup[0], "    si A[k] > 0", "        Agregar(B, k)"], body }));
});
