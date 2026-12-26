import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "./support/ComplexityCoverage.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { formatOrder } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { exitValueExpression } from "../src/complex/iteration/RankingAnalysis.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { parseAsymptoticNotation } from "./support/AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";

const STAIRCASE = [
    "BUSCAR_ESCALERA(M[][], n, x)",
    "    i = 0",
    "    j = n - 1",
    "    mientras i < n y j >= 0",
    "        si M[i][j] == x",
    "            retornar VERDAD",
    "        si M[i][j] > x",
    "            j = j - 1",
    "        sino",
    "            i = i + 1",
    "    retornar FALSO"
];
const BINARY_SEARCH = [
    "BUSQUEDA_BINARIA(A[], x)",
    "    p = 0",
    "    r = Longitud(A) - 1",
    "    mientras p <= r",
    "        q = Piso((p + r) / 2)",
    "        si A[q] == x",
    "            retornar q",
    "        sino si A[q] < x",
    "            p = q + 1",
    "        sino",
    "            r = q - 1",
    "    retornar -1"
];
const MERGE_TWO = [
    "MEZCLAR(A[], B[])",
    "    C = []",
    "    i = 0",
    "    j = 0",
    "    k = 0",
    "    mientras i < Longitud(A) y j < Longitud(B)",
    "        si A[i] <= B[j]",
    "            C[k] = A[i]",
    "            i = i + 1",
    "        sino",
    "            C[k] = B[j]",
    "            j = j + 1",
    "        k = k + 1",
    "    mientras i < Longitud(A)",
    "        C[k] = A[i]",
    "        i = i + 1",
    "        k = k + 1",
    "    mientras j < Longitud(B)",
    "        C[k] = B[j]",
    "        j = j + 1",
    "        k = k + 1",
    "    retornar C"
];
const MERGE = [
    "MEZCLA(A[], p, q, r)",
    "    L = []",
    "    R = []",
    "    n1 = q - p + 1",
    "    n2 = r - q",
    "    para i = 0 hasta n1 - 1",
    "        L[i] = A[p + i]",
    "    para j = 0 hasta n2 - 1",
    "        R[j] = A[q + j + 1]",
    "    i = 0",
    "    j = 0",
    "    k = p",
    "    mientras i < n1 y j < n2",
    "        si L[i] <= R[j]",
    "            A[k] = L[i]",
    "            i = i + 1",
    "        sino",
    "            A[k] = R[j]",
    "            j = j + 1",
    "        k = k + 1",
    "    mientras i < n1",
    "        A[k] = L[i]",
    "        i = i + 1",
    "        k = k + 1",
    "    mientras j < n2",
    "        A[k] = R[j]",
    "        j = j + 1",
    "        k = k + 1"
];

test("una suma de holguras acota la escalera y el testigo obtiene Θ(n)", () => {
    assert.deepEqual(scenario(STAIRCASE, "best"), exact("O(1)"));
    assert.deepEqual(scenario(STAIRCASE, "worst"), exact("O(n)"));
});

test("la búsqueda binaria reduce su intervalo a la mitad en cada camino", () => {
    const report = analyze(BINARY_SEARCH);
    const node = report.statementsCost[0];

    assert.equal(node.bestBigO, "O(1)");
    assert.equal(node.worstBigO, "O(log n)");
    // Ambos son ajustados; sólo queda la condición de dominio del
    // logaritmo (Longitud(A) + 1 > 1), que se descarga en otro bloque.
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.best, "exact");
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.worst, "exact");

    const lowerBound = analyze([
        "LIMITE_INFERIOR(A[], x)",
        "    p = 0",
        "    r = Longitud(A)",
        "    mientras p < r",
        "        q = Piso((p + r) / 2)",
        "        si A[q] < x",
        "            p = q + 1",
        "        sino",
        "            r = q",
        "    retornar p"
    ]).statementsCost[0];

    // Toda ejecución reduce el intervalo a algo entre la mitad menos uno y
    // la mitad: Θ(log n) en ambos escenarios.
    assert.equal(lowerBound.bestBigO, "O(log n)");
    assert.equal(
        lowerBound.scenarioAsymptoticAnalysis.confidence.best,
        "exact"
    );
});

test("un índice que se duplica hacia la cota da O(log n)", () => {
    const node = analyze([
        "HUNDIR(A[], n)",
        "    i = 0",
        "    mientras 2 * i + 1 < n",
        "        c = 2 * i + 1",
        "        si c + 1 < n y A[c + 1] > A[c]",
        "            c = c + 1",
        "        si A[i] >= A[c]",
        "            retornar i",
        "        t = A[i]",
        "        A[i] = A[c]",
        "        A[c] = t",
        "        i = c",
        "    retornar i"
    ]).statementsCost[0];

    assert.equal(node.bestBigO, "O(1)");
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.best, "exact");
    assert.equal(node.worstBigO, "O(log n)");
    // Llegar a una hoja exige un testigo que conserve el orden de montículo.
    assert.equal(
        node.scenarioAsymptoticAnalysis.confidence.worst,
        "upper-bound"
    );
});

test("las funciones de rango rechazan ciclos sin progreso garantizado", () => {
    for (const lines of [
        // Un camino no avanza.
        [
            "F(A[])",
            "    i = 0",
            "    mientras i < Longitud(A)",
            "        si A[i] > 0",
            "            i = i + 1",
            "    retornar i"
        ],
        // p = q puede no avanzar cuando r = p + 1.
        [
            "F(A[], x)",
            "    p = 0",
            "    r = Longitud(A)",
            "    mientras p < r",
            "        q = Piso((p + r) / 2)",
            "        si A[q] < x",
            "            p = q",
            "        sino",
            "            r = q",
            "    retornar p"
        ],
        // Una división real se acerca a 0 sin alcanzarlo.
        [
            "F(n)",
            "    i = n",
            "    j = 0",
            "    mientras i > 0 y j < n",
            "        si i > j",
            "            i = i / 2",
            "        sino",
            "            i = i / 3",
            "    retornar i"
        ]
    ]) {
        assert.equal(
            scenario(lines, "worst").notation,
            "O(?)",
            lines[3] ?? lines[2]
        );
    }
});

test("los valores de salida y un contador exacto dan Θ(n + m) en la mezcla", () => {
    assert.deepEqual(scenario(MERGE_TWO, "best"), exact("O(n + m)"));
    assert.deepEqual(scenario(MERGE_TWO, "worst"), exact("O(n + m)"));
    assert.deepEqual(
        scenario(MERGE, "worst"),
        exact("O((q - p) + (r - q))")
    );
    assert.deepEqual(
        scenario([
            ...MERGE,
            "ORDENA_MEZCLA(A[], p, r)",
            "    si p < r",
            "        q = Piso((p + r) / 2)",
            "        ORDENA_MEZCLA(A, p, q)",
            "        ORDENA_MEZCLA(A, q + 1, r)",
            "        MEZCLA(A, p, q, r)"
        ], "worst"),
        exact("O(n log n)")
    );
});

test("sin contador exacto no se cancelan los valores de salida; con usos no lineales queda un techo", () => {
    // Un camino avanza i y j a la vez: i + j no cuenta las vueltas.
    assert.notDeepEqual(
        scenario([
            "F(A[], B[])",
            "    i = 0",
            "    j = 0",
            "    mientras i < Longitud(A) y j < Longitud(B)",
            "        si A[i] <= B[j]",
            "            i = i + 1",
            "        sino",
            "            i = i + 1",
            "            j = j + 1",
            "    mientras i < Longitud(A)",
            "        i = i + 1",
            "    mientras j < Longitud(B)",
            "        j = j + 1",
            "    retornar i"
        ], "worst"),
        exact("O(n + m)")
    );
    // El costo depende del cuadrado de un valor de salida, que llega hasta n.
    assert.deepEqual(
        scenario([
            "F(A[], B[])",
            "    i = 0",
            "    j = 0",
            "    mientras i < Longitud(A) y j < Longitud(B)",
            "        si A[i] <= B[j]",
            "            i = i + 1",
            "        sino",
            "            j = j + 1",
            "    para k = 0 hasta i",
            "        para l = 0 hasta i",
            "            escribir l",
            "    retornar i"
        ], "worst"),
        { outcome: "upper-bound", notation: "O(n^2 + m)" }
    );
});

test("las esquinas de los valores de salida deciden el orden", () => {
    const classifier = new AsymptoticClassifier();
    const length = Cost.call("Longitud", [Cost.symbol("A")]);
    const exit = exitValueExpression("i@1:1", Cost.constant(0), length);
    const rest = Cost.maximum([
        Cost.constant(0),
        Cost.difference(length, exit)
    ]);

    // i + (n - i) = n en toda la caja.
    const uniform = classifier.classify(Cost.sum([exit, rest]));

    assert.equal(formatOrder(uniform), "O(Longitud(A))");
    assert.equal(uniform.boundKind, "tight");

    // n - i va de n a 0: sólo una cota superior.
    const partial = classifier.classify(rest);

    assert.equal(formatOrder(partial), "O(Longitud(A))");
    assert.equal(partial.boundKind, "upper");

    // i² no es multilineal, pero crece con i: su techo está en una esquina.
    const square = classifier.classify(Cost.product([exit, exit]));

    assert.equal(formatOrder(square), "O(Longitud(A)^2)");
    assert.equal(square.boundKind, "upper");

    // i (n - i) sube y luego baja: su máximo no está en ninguna.
    assert.equal(classifier.classify(Cost.product([exit, rest])).known, false);
});

test("la partición mide su rango con el segmento r - p", () => {
    const lines = [
        "PARTICION(A[], p, r)",
        "    x = A[r]",
        "    i = p - 1",
        "    para j = p hasta r - 1",
        "        si A[j] <= x",
        "            i = i + 1",
        "            t = A[i]",
        "            A[i] = A[j]",
        "            A[j] = t",
        "    t = A[i + 1]",
        "    A[i + 1] = A[r]",
        "    A[r] = t",
        "    retornar i + 1"
    ];

    assert.deepEqual(scenario(lines, "best"), exact("O(r - p)"));
    assert.deepEqual(scenario(lines, "worst"), exact("O(r - p)"));
});

test("el oráculo empírico confirma la mezcla y la escalera", async () => {
    const sizes = [32, 128, 512];
    const ascending = size => Array.from({ length: size }, (_, k) => k);
    const merge = await compileMeasuredFunction(MERGE_TWO, "MEZCLAR");
    const staircase = await compileMeasuredFunction(STAIRCASE, "BUSCAR_ESCALERA");
    const growth = (measurements, notation) =>
        checkGrowth({
            measurements,
            notation: parseAsymptoticNotation(notation),
            variables: size => ({ n: size, m: size }),
            direction: "tight"
        }).verdict;

    assert.equal(
        growth(
            await measureSteps(merge, {
                sizes,
                input: size => [ascending(size), ascending(size)]
            }),
            "n + m"
        ),
        "consistent"
    );
    // Matriz constante mayor que x: la escalera baja una columna por vuelta.
    assert.equal(
        growth(
            await measureSteps(staircase, {
                sizes,
                input: size => [
                    Array.from({ length: size }, () =>
                        Array.from({ length: size }, () => 9)
                    ),
                    size,
                    0
                ]
            }),
            "n"
        ),
        "consistent"
    );
});

function exact(notation) {
    return { outcome: "exact", notation };
}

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
    const details = summary.functions[summary.functions.length - 1].scenarios[name];

    return {
        outcome: details.outcome,
        notation: details.notation
    };
}
