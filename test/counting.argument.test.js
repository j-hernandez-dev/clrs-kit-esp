import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import { analyzeCountingBound } from "../src/complex/iteration/CountingArgument.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import {
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";

// Argumento de conteo: un límite que sólo crece al marcar por primera vez
// una casilla de un arreglo de marcas (la cola de una búsqueda en anchura).

const HEAD = [
    "BFS(G[][], n, s)",
    "    visitado = []",
    "    para v = 0 hasta n - 1",
    "        visitado[v] = FALSO",
    "    cola = []",
    "    cola[0] = s",
    "    cabeza = 0",
    "    final = 1",
    "    visitado[s] = VERDAD"
];
const bfs = (body, before = []) => [
    ...HEAD,
    ...before,
    "    mientras cabeza < final",
    "        u = cola[cabeza]",
    "        cabeza = cabeza + 1",
    ...body,
    "    retornar visitado"
];
const ENQUEUE = [
    "        para v = 0 hasta n - 1",
    "            si G[u][v] == 1 y no visitado[v]",
    "                visitado[v] = VERDAD",
    "                cola[final] = v",
    "                final = final + 1"
];

test("cada vértice entra una vez a la cola: la búsqueda en anchura es O(n²)", async () => {
    const lines = bfs(ENQUEUE);
    const loop = whileLoop(lines);
    const counting = analyzeCountingBound(parse(lines).statements[0], loop, "final");

    assert.deepEqual(counting.arrays, ["visitado"]);
    assert.equal(counting.sites.length, 1);

    // Sin aristas sólo se visita s: una vuelta de n pasos. Con todas, a lo
    // sumo n vueltas.
    assert.deepEqual(scenarios(lines), {
        best: "exact O(n)",
        worst: "upper-bound O(n^2)"
    });

    const compiled = await compileMeasuredFunction(lines, "BFS");
    const square = (size, value) =>
        Array.from({ length: size }, () => Array.from({ length: size }, () => value));
    const [small, large] = await measureSteps(compiled, {
        sizes: [16, 64],
        input: size => [square(size, 1), size, 0]
    });

    assert.ok(large.steps < small.steps * 16 * 1.6, `${small.steps} → ${large.steps}`);
});

test("la marca también puede escribirse como `visitado[v] == FALSO`", () => {
    assert.deepEqual(
        scenarios(bfs([
            "        para v = 0 hasta n - 1",
            "            si G[u][v] == 1 y visitado[v] == FALSO",
            "                visitado[v] = VERDAD",
            "                cola[final] = v",
            "                final = final + 1"
        ])),
        { best: "exact O(n)", worst: "upper-bound O(n^2)" }
    );
});

test("sin una marca nueva por incremento no hay conteo", () => {
    const cases = {
        // Desmarcar devuelve capacidad.
        desmarca: bfs(["        visitado[u] = FALSO", ...ENQUEUE]),
        // Otro nombre para el mismo arreglo puede desmarcar.
        alias: bfs(["        otro[u] = FALSO", ...ENQUEUE], ["    otro = visitado"]),
        // El incremento no marca nada.
        "sin marca": bfs([
            "        para v = 0 hasta n - 1",
            "            si G[u][v] == 1 y no visitado[v]",
            "                cola[final] = v",
            "                final = final + 1"
        ]),
        // El incremento está fuera de la rama que marca.
        "fuera de la rama": bfs([
            "        para v = 0 hasta n - 1",
            "            si G[u][v] == 1 y no visitado[v]",
            "                visitado[v] = VERDAD",
            "            final = final + 1"
        ]),
        // Dos incrementos por marca.
        "dos incrementos": bfs([
            "        para v = 0 hasta n - 1",
            "            si G[u][v] == 1 y no visitado[v]",
            "                visitado[v] = VERDAD",
            "                final = final + 1",
            "                final = final + 1"
        ]),
        // El índice sale de la cola: su rango no está acotado.
        "índice de la cola": bfs([
            "        si no visitado[u]",
            "            visitado[u] = VERDAD",
            "            cola[final] = u",
            "            final = final + 1"
        ]),
        // El rango crece dentro del ciclo.
        "rango que crece": bfs(["        n = n + 1", ...ENQUEUE]),
        // Con `o`, la rama puede entrar con la casilla ya marcada.
        disyunción: bfs([
            "        para v = 0 hasta n - 1",
            "            si G[u][v] == 1 o no visitado[v]",
            "                visitado[v] = VERDAD",
            "                cola[final] = v",
            "                final = final + 1"
        ])
    };

    for (const [label, lines] of Object.entries(cases)) {
        assert.equal(
            analyzeCountingBound(parse(lines).statements[0], whileLoop(lines), "final"),
            null,
            label
        );
        assert.equal(scenarios(lines).worst, "conditional O(?)", label);
    }
});

function whileLoop(lines) {
    return parse(lines).statements[0].body.statements.find(statement =>
        statement.type === "WhileStatement"
    );
}

const parsed = new Map();

function parse(lines) {
    const source = lines.join("\n");

    if (!parsed.has(source)) {
        const { ast } = parseSource(source);

        new SemanticAnalyzer().analyze(ast);
        parsed.set(source, ast);
    }

    return parsed.get(source);
}

function scenarios(lines) {
    const report = new CostAnalysisVisitor().costAnalysis(parse(lines));
    const result = {};

    for (const which of ["best", "worst"]) {
        const details = summarizeComplexityCoverage({
            report,
            functionName: "BFS",
            scenario: which
        }).functions.find(item => item.name === "BFS").scenarios[which];

        result[which] = `${details.outcome} ${details.notation}`;
    }

    return result;
}
