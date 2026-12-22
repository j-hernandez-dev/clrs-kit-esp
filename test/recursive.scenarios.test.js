import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { parseAsymptoticNotation } from "./support/AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";

const RECURSIVE_SEARCH = [
    "BUSCA(A[], x, p, r)",
    "    si p > r",
    "        retornar -1",
    "    q = Piso((p + r) / 2)",
    "    si A[q] == x",
    "        retornar q",
    "    si A[q] < x",
    "        retornar BUSCA(A, x, q + 1, r)",
    "    retornar BUSCA(A, x, p, q - 1)"
];

test("una salida temprana que un testigo toma da el mejor caso de una recursión", () => {
    const node = analyze(RECURSIVE_SEARCH).statementsCost[0];

    // Con x igual a la constante del arreglo, la primera llamada retorna.
    assert.equal(node.bestBigO, "O(1)");
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.best, "exact");
});

test("las llamadas recursivas exclusivas se combinan con el máximo, no con la suma", () => {
    const node = analyze(RECURSIVE_SEARCH).statementsCost[0];

    // Antes, `si … retornar BUSCA(der)` seguido de `retornar BUSCA(izq)`
    // sumaba ambas llamadas: 2T(n/2) + c = O(n).
    assert.equal(node.worstBigO, "O(log n)");
    // Con x mayor que todo, la recursión siempre va a la derecha: Θ(log n).
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.worst, "exact");
});

test("una única llamada recursiva en todos los caminos fija el mejor caso", () => {
    const node = analyze([
        "POTENCIA(x, n)",
        "    si n == 0",
        "        retornar 1",
        "    z = POTENCIA(x, Piso(n / 2))",
        "    si n % 2 == 0",
        "        retornar z * z",
        "    retornar x * z * z"
    ]).statementsCost[0];

    assert.equal(node.bestBigO, "O(log n)");
    assert.equal(node.worstBigO, "O(log n)");
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.best, "exact");
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.worst, "exact");
});

test("Lamé y los testigos de la reducción euclidiana ajustan ambos casos", () => {
    for (const lines of [
        [
            "MCD(a, b)",
            "    si b == 0",
            "        retornar a",
            "    retornar MCD(b, a % b)"
        ],
        [
            "MCD(a, b)",
            "    mientras b != 0",
            "        r = a % b",
            "        a = b",
            "        b = r",
            "    retornar a"
        ]
    ]) {
        const summary = scenario(lines, "worst");

        assert.notEqual(summary.notation, "O(?)", lines[1]);
        assert.match(summary.notation, /^O\(log [bn]\)$/u, lines[1]);
        assert.equal(summary.outcome, "exact", lines[1]);
        assert.equal(scenario(lines, "best").notation, "O(1)", lines[1]);
    }

    // Con base b == 1 el resto puede llegar a 0 y la recursión no termina.
    assert.equal(
        scenario([
            "G(a, b)",
            "    si b == 1",
            "        retornar a",
            "    retornar G(b, a % b)"
        ], "worst").notation,
        "O(?)"
    );
});

test("las recursiones sin salida controlable no afirman un mejor caso", () => {
    // Reescribir el arreglo antes de llamarse rompe los testigos ordenados.
    assert.notEqual(
        scenario([
            "F(A[], p, r)",
            "    si p >= r",
            "        retornar 0",
            "    si A[p] > A[r]",
            "        A[p] = A[r]",
            "        retornar F(A, p + 1, r)",
            "    retornar 1"
        ], "worst").outcome,
        "exact"
    );

    // Dos mitades siempre: T(n) = 2T(n/2) + c es Θ(n).
    assert.deepEqual(
        scenario([
            "F(A[], p, r)",
            "    si p >= r",
            "        retornar 0",
            "    q = Piso((p + r) / 2)",
            "    si A[q] == 7",
            "        retornar 1",
            "    retornar F(A, p, q) + F(A, q + 1, r)"
        ], "worst"),
        { outcome: "exact", notation: "O(n)" }
    );
});

test("el oráculo empírico confirma la búsqueda binaria recursiva", async () => {
    const compiled = await compileMeasuredFunction(RECURSIVE_SEARCH, "BUSCA");
    const constant = size => Array.from({ length: size }, () => 5);
    const growth = async (input, notation) =>
        checkGrowth({
            measurements: await measureSteps(compiled, {
                sizes: [64, 4096, 262144],
                input
            }),
            notation: parseAsymptoticNotation(notation),
            variables: size => ({ n: size }),
            direction: "tight"
        }).verdict;

    assert.equal(
        await growth(size => [constant(size), 5, 0, size - 1], "1"),
        "consistent"
    );
    assert.equal(
        await growth(size => [constant(size), 9, 0, size - 1], "log n"),
        "consistent"
    );
});

function analyze(lines) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    return new CostAnalysisVisitor().costAnalysis(ast);
}

function scenario(lines, name) {
    const summary = summarizeComplexityCoverage({
        report: analyze(lines),
        scenario: name
    });
    const details = summary.functions.at(-1).scenarios[name];

    return {
        outcome: details.outcome,
        notation: details.notation
    };
}
