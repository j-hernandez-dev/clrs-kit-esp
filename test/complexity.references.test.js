import assert from "node:assert/strict";
import test from "node:test";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { arrayRanks } from "../src/complex/control-flow/ArrayRanks.js";
import { analyzeReferences } from "../src/complex/control-flow/ReferenceAnalysis.js";
import { arrayEffects } from "../src/complex/function-semantics/SizeEffects.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { complexityAuditControls } from "./fixtures/complexity-audit-controls.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";
import { affineKey, symbolAffine } from "../src/complex/algebra/AffineForm.js";

function scope(lines, helpers = "") {
    const source = ["F(A[], M[][], n)", ...lines.map(line => "    " + line), "    retornar n"].join("\n");
    const { ast } = parseSource(source + "\n" + helpers);
    const statements = ast.statements[0].body.statements;
    const memory = analyzeReferences(ast);
    const relation = (a, b, at = statements.at(-1)) => memory.relation(at, a, b);
    return { ast, statements, memory, relation };
}

test("copiar una referencia, reasignar, leer y copiar escalares son operaciones distintas", () => {
    const { statements, relation } = scope([
        "B = (A)", "C = B", "k = n", "B = []", "D = B", "leer B"
    ]);
    assert.equal(relation("A", "B", statements[1]), "must");
    assert.equal(relation("A", "C"), "must");
    assert.equal(relation("A", "D"), "none");
    assert.equal(relation("B", "D", statements[5]), "must");
    assert.equal(relation("B", "D"), "none");
    assert.equal(relation("n", "k"), "none");
});

test("la unión conserva la incertidumbre, corta retornos y alcanza el punto fijo del ciclo", () => {
    const { relation, statements } = scope([
        "X = []", "B = X", "C = X", "mientras n > 0", "    C = B",
        "    B = A", "    n = n - 1", "si n == 0", "    Z = X", "    retornar n",
        "sino", "    Z = A"
    ]);
    assert.equal(relation("C", "A", statements[3]), "may");
    assert.equal(relation("C", "X"), "may");
    assert.equal(relation("Z", "A"), "must");
    const conditional = scope(["si n > 0", "    B = A", "sino", "    B = []"]);
    assert.equal(conditional.relation("A", "B"), "may");
});

test("Copiar es profundo: ninguna fila se comparte con el original, y las que coinciden siguen coincidiendo", () => {
    const { relation } = scope([
        "B = Copiar(M)", "fila = M[0]", "M[0] = []", "primera = B[0]", "segunda = B[1]", "nueva = M[0]",
        "L = [[1], [2]]", "D = Copiar(L)", "x = L[0]", "z = D[0]", "w = D[1]", "r = D[n]",
        "S = [A, A, x]", "T = Copiar(S)", "a = T[0]", "b = T[1]", "c = T[2]", "U = Copiar(T)", "d = U[0]"
    ]);
    assert.equal(relation("B", "M"), "none");
    assert.equal(relation("primera", "fila"), "none");
    assert.equal(relation("primera", "nueva"), "none");
    // Dos posiciones de la matriz recibida pueden tener la misma fila; las de su copia, también.
    assert.equal(relation("primera", "segunda"), "may");
    assert.equal(relation("x", "z"), "none");
    assert.equal(relation("z", "w"), "none");
    assert.equal(relation("r", "x"), "none");
    assert.equal(relation("r", "w"), "may");
    assert.equal(relation("a", "b"), "must");
    assert.equal(relation("a", "c"), "none");
    assert.equal(relation("a", "A"), "none");
    assert.equal(relation("a", "d"), "none");
});

test("una escritura de fila afecta a su región y no a la longitud exterior", () => {
    const { statements, memory, relation } = scope([
        "R = M[0]", "B = Copiar(M)", "S = B[0]", "B[0][n] = 1", "M[1] = A", "T = M[1]",
        "L = [A, []]", "C = L[0]", "L[n] = R", "D = L[0]"
    ]);
    const refs = memory.receiver(statements[3].left);
    assert.ok(refs.definite.has("S"));
    assert.ok(!refs.names.has("R") && !refs.names.has("M") && !refs.names.has("B"));
    assert.equal(relation("A", "T"), "must");
    assert.equal(relation("A", "C"), "must");
    assert.equal(relation("A", "D"), "may");
    assert.equal(relation("R", "D"), "may");
});

test("los niveles de un arreglo se ven en su uso, aunque declare menos corchetes", () => {
    const { ast } = parseSource(`T = [[1], [2]]
F(M[], B, C, D, E, k, x)
    q = M[0]
    escribir q[k], T[0][0]
    fila = FILA(B)
    escribir fila[0]
    Agregar(C, [k])
    N = Copiar(D)
    RECORRER(N[k])
    caja = [E]
    escribir caja[0][k]
    z = x
FILA(P)
    retornar P[1]
RECORRER(P)
    escribir Longitud(P)
CICLO(X[])
    X[0] = X
`);
    const functions = new Map(ast.statements.filter(({ body }) => body != null).map(node => [node.identifier.name, node]));
    const rankOf = arrayRanks(ast);
    const ranks = (name, names) => names.map(item => rankOf(functions.get(name), item));

    assert.deepEqual(ranks("F", ["M", "B", "C", "D", "E", "k", "x", "q", "fila", "N", "T"]), [2, 2, 2, 2, 1, 0, 0, 1, 1, 2, 2]);
    assert.deepEqual([...ranks("FILA", ["P"]), ...ranks("RECORRER", ["P"])], [2, 1]);
    // Un arreglo dentro de sí mismo no tiene un nivel máximo.
    assert.equal(ranks("CICLO", ["X"])[0], 4);
});

test("los retornos se instancian con los argumentos del llamador sin confundir ámbitos", () => {
    const { relation } = scope([
        "B = FRENTE(A)", "C = FRENTE([])", "R = FILA(M)", "S = M[0]", "D = NUEVO(A)"
    ], [
        "FRENTE(X[])", "    retornar IDENTIDAD(X)",
        "IDENTIDAD(B[])", "    aux = B", "    retornar aux",
        "FILA(X[][])", "    retornar X[0]",
        "NUEVO(X[])", "    retornar Copiar(X)"
    ].join("\n"));
    assert.equal(relation("A", "B"), "must");
    assert.equal(relation("A", "C"), "none");
    assert.equal(relation("R", "S"), "must");
    assert.equal(relation("D", "A"), "none");
});

test("el mismo parámetro real en dos posiciones y una copia independiente no son equivalentes", () => {
    const { statements, memory } = scope([
        "B = A", "H(A, B)", "H(A, Copiar(A))"
    ], "H(X[], Y[])\n    Y[0] = 0");
    const [, shared, separate] = statements;
    assert.equal(memory.relation(shared, ...shared.arguments), "must");
    assert.equal(memory.relation(separate, ...separate.arguments), "none");
    const { ast } = parseSource("H(X[], Y[])\n    Y[0] = 0");
    const write = ast.statements[0].body.statements[0].left;
    const refs = analyzeReferences(ast).receiver(write);
    assert.ok(refs.names.has("X") && !refs.definite.has("X"));
    assert.deepEqual([...refs.parameters], ["Y"]);
});

test("los sitios repetidos no demuestran identidad y las operaciones in situ conservan el contenedor", () => {
    const { relation } = scope([
        "B = Agregar(A, 1)", "C = Invertir(B)", "D = Ordenar(C)",
        "X = []", "mientras n > 0", "    Y = X", "    X = []", "    n = n - 1"
    ]);
    assert.equal(relation("D", "A"), "must");
    assert.equal(relation("X", "Y"), "may");
});

test("las obligaciones de escritura se trasladan por cadenas de alias y funciones", () => {
    const { ast } = parseSource([
        "PON(T[], k)", "    X = T", "    X[k] = 0",
        "ENVIA(U[], p)", "    V = U", "    PON((V), p)",
        "CORTA(W[], i)", "    V = W", "    V = []", "    PON(V, i)"
    ].join("\n"));
    const effects = arrayEffects(ast);
    const writes = effects.get("ENVIA").arrays.get("U");
    assert.equal(writes.grows, false);
    assert.deepEqual(writes.bounds.map(affineKey), [affineKey(symbolAffine("p"))]);
    assert.equal(effects.get("CORTA").arrays.size, 0);
});

function analyzeLoop(init, write, helper = "") {
    const source = [
        ...helper ? [helper] : [],
        "F(A[])", ...init.map(line => "    " + line),
        "    i = 0", "    mientras i < Longitud(A)", "        " + write,
        "        i = i + 1", "    retornar i"
    ].join("\n");
    return analyzeCoverageCase({ source, scenario: "both", functionName: "F" });
}

function assertMutable({ report, summary, termination }) {
    const flow = report.controlFlowAnalysis.getFunction("F");
    const [loop] = flow.ir.loops;
    const analysis = report.iterationAnalysis.get(loop.source);
    assert.equal(analysis.code, "CLRS_ITERATION_BOUND_MUTATED");
    assert.equal(termination, "may-terminate");
    assert.equal(analysis.termination.guaranteed, false);
    const block = report.statementsCost.at(-1).instructions.find(item => item.type === "WhileBlock");
    assert.equal(block.iterationAnalysis, analysis);
    assert.equal(block.instructions[0].iterationAnalysis, analysis);
    const target = summary.functions.find(fn => fn.name === "F");
    for (const scenario of Object.values(target.scenarios)) {
        assert.equal(scenario.notation, "O(?)");
        assert.ok(scenario.unknownCodes.includes(analysis.code));
    }
}

test("el control de alias alcanza n² vueltas y su límite estabilizado demuestra la terminación", async () => {
    const { entry } = complexityAuditControls.find(item => item.entry.id === "alias");
    const analyzed = analyzeCoverageCase({ ...entry, scenario: "both" });
    assert.equal(analyzed.termination, "terminates");
    for (const scenario of Object.values(analyzed.summary.functions[0].scenarios)) {
        assert.equal(scenario.outcome, "exact");
        assert.equal(scenario.notation, "O(n^2)");
    }
    const [loop] = analyzed.report.iterationAnalysis.all();
    assert.equal(loop.termination.guaranteed, true);
    assert.match(loop.termination.evidence[0], /línea 7.*B, que comparte referencia con A/u);
    const fn = await compileMeasuredFunction(entry.source, "F");
    for (const size of [4, 8, 16, 32]) {
        const result = await fn.invoke([Array(size).fill(1)]);
        assert.equal(result.status, "returned");
        assert.equal(result.value, size ** 2);
    }
});

const put = "PON(X[], k)\n    Y = X\n    Y[k] = 0";

test("una mutación posible por índice, lectura o llamada impide certificar el límite", () => {
    for (const [init, write, helper] of [
        [["B = (A)", "C = B"], "C[i + 1] = 0"],
        [["B = A"], "PON(B, i + 1)", put],
        [["B = A"], "PON(B, i + 1)", put.replace("X[]", "X")],
        [["B = A"], "leer B[i]"],
        [["B = A"], "Agregar(B, 1)"],
        [["B = []", "si A[0] > 0", "    B = A"], "B[i + 1] = 1"],
        [["B = DEV(A)"], "B[i + 1] = 0", "DEV(X[])\n    retornar X"],
        [["B = DEV(A)"], "B[i + 1] = 0", "DEV(X)\n    retornar X"],
        [["M = [A]"], "M[0][i + 1] = 1"]
    ]) assertMutable(analyzeLoop(init, write, helper));
});

test("un arreglo global que cambia una función puede ser el que recibe o el que limita un ciclo", () => {
    const program = (before, limit, body) => [
        "G = [1, 2, 3]", "F(G)", ...before, "F(A[])", "    i = 0", `    mientras i < Longitud(${limit})`, `        ${body}`, "        i = i + 1"
    ].join("\n");
    const grow = ["CRECE()", "    G[Longitud(G)] = 1"];

    for (const [before, limit, body] of [
        [[], "A", "G[Longitud(G)] = 0"],
        [[], "A", "Agregar(G, 1)"],
        [[], "G", "Agregar(A, 1)"],
        [grow, "G", "CRECE()"],
        [grow, "A", "CRECE()"],
        [[...grow, "OTRA()", "    CRECE()"], "A", "OTRA()"],
        [["DAME()", "    retornar G"], "A", "Agregar(DAME(), 1)"]
    ]) {
        assertMutable(analyzeCoverageCase({ source: program(before, limit, body), scenario: "both", functionName: "F" }));
    }
    // Escribir dentro del arreglo no lo alarga, aunque sea el mismo; leerlo, tampoco.
    for (const body of ["G[i] = 0", "x = G[0]", "B = Copiar(A)\n        B[Longitud(B)] = 1"]) {
        const { summary, termination } = analyzeCoverageCase({ source: program([], "A", body), scenario: "both", functionName: "F" });

        assert.equal(termination, "terminates", body);
        assert.equal(summary.functions.find(fn => fn.name === "F").scenarios.worst.notation, body.includes("Copiar") ? "O(n^2)" : "O(n)", body);
    }
});

test("escribir en una copia dentro de una función no cambia la longitud recibida", () => {
    const helper = "PON(X[], k)\n    Y = Copiar(X)\n    Y[k + 1] = 0";
    const { termination, summary } = analyzeLoop(["B = A"], "PON(B, i)", helper);
    assert.equal(termination, "terminates");
    const target = summary.functions.find(fn => fn.name === "F");
    // Copiar n elementos dentro de n vueltas sí tiene costo cuadrático.
    assert.equal(target.scenarios.worst.notation, "O(n^2)");
});

test("una cota probada por un alias seguro o un contenedor independiente conserva Θ(n)", () => {
    for (const [init, write, helper] of [
        [["B = A"], "B[i] = 0"],
        [["B = A"], "PON(B, i)", put],
        [["B = A", "B = []"], "B[i + 1] = 0"],
        [["B = Copiar(A)"], "B[i + 1] = 1"],
        [["M = [A, []]"], "M[1][i + 1] = 1"]
    ]) {
        const { termination, summary } = analyzeLoop(init, write, helper);
        assert.equal(termination, "terminates", write);
        const target = summary.functions.find(fn => fn.name === "F");
        for (const scenario of Object.values(target.scenarios)) {
            assert.equal(scenario.outcome, "exact", write);
            assert.equal(scenario.notation, "O(n)", write);
        }
    }
});

test("un índice descendente acotado no alarga el arreglo; iniciar en su longitud sí puede hacerlo", () => {
    // Reducido de la semilla 1079. La guarda externa garantiza una longitud positiva.
    for (const name of ["A", "B"]) {
        const descend = divisor => analyzeLoop(["B = A"], [
            "para j = Piso(Longitud(A) / " + divisor + ") bajahasta 0",
            "    " + name + "[j] = 0"
        ].join("\n        "));
        const { summary, termination } = descend(2);
        assert.equal(termination, "terminates", name);
        for (const scenario of Object.values(summary.functions[0].scenarios)) {
            assert.equal(scenario.outcome, "exact", name);
            assert.equal(scenario.notation, "O(n^2)", name);
        }
        const unsafe = descend(1);
        assert.equal(unsafe.termination, "may-terminate", name);
        const { best, worst } = unsafe.summary.functions[0].scenarios;
        assert.equal(best.boundKind, "lower");
        assert.equal(worst.notation, "O(?)");
        assert.ok(worst.unknownCodes.includes("CLRS_ITERATION_BOUND_MUTATED"));
    }
});
