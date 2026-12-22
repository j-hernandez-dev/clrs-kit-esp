import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { AsymptoticClassifier } from "../src/complex/asymptotic/AsymptoticClassifier.js";
import { formatOrder } from "../src/complex/asymptotic/AsymptoticOrder.js";
import { closedFormSummation } from "../src/complex/asymptotic/SummationClosedForm.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { parseAsymptoticNotation } from "./support/AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";

const n = Cost.symbol("n");
const i = Cost.symbol("i");
const t = Cost.symbol("t");
const one = Cost.constant(1);
const MEASURES = { allowedSymbols: new Set(["n"]) };
const ORDERED_TRIPLES = [
    "TRIOS(n)",
    "    c = 0",
    "    para i = 1 hasta n",
    "        para j = i + 1 hasta n",
    "            para k = j + 1 hasta n",
    "                c = c + 1",
    "    retornar c"
];

test("una sumatoria triangular anidada tiene forma cerrada exacta", () => {
    // Σ_{i=1}^{n} Σ_{t=0}^{n-i-1} (n - 1 - t - i) = n(n - 1)(n - 2)/6.
    const inner = Cost.summation(
        "t",
        Cost.constant(0),
        Cost.difference(
            Cost.maximum([Cost.constant(0), Cost.difference(n, i)]),
            one
        ),
        Cost.maximum([
            Cost.constant(0),
            Cost.difference(n, Cost.sum([one, t, i]))
        ])
    );
    const closed = closedFormSummation(
        Cost.summation("i", one, n, inner)
    );
    const evaluate = value => evaluateAt(closed, value);

    for (const size of [3, 5, 10]) {
        assert.ok(
            Math.abs(evaluate(size) - size * (size - 1) * (size - 2) / 6) < 1e-9,
            String(size)
        );
    }
});

test("la forma cerrada se rechaza si un rango puede ser más que vacío", () => {
    // j = i + 5 hasta n: para i > n - 4 el rango tiene longitud negativa y
    // S(b) - S(a - 1) restaría términos inexistentes.
    assert.equal(
        closedFormSummation(
            Cost.summation(
                "i",
                one,
                n,
                Cost.summation(
                    "j",
                    Cost.sum([i, Cost.constant(5)]),
                    n,
                    Cost.symbol("j")
                )
            )
        ),
        null
    );
});

test("las identidades de sumatorias distinguen órdenes ajustados de cotas", () => {
    const classifier = new AsymptoticClassifier();
    const classify = expression => {
        const order = classifier.classify(expression, MEASURES);

        return `${formatOrder(order)} ${order.boundKind}`;
    };
    const log = argument => Cost.logarithm(argument, Cost.constant(2));

    // Σ_{t=0}^{n} log(t + 1): el término en 0 es finito.
    assert.equal(
        classify(Cost.summation("t", Cost.constant(0), n, log(Cost.sum([t, one])))),
        "O(n log n) tight"
    );
    // Σ log(n - 1 - t): se recorre al revés.
    assert.equal(
        classify(
            Cost.summation(
                "t",
                Cost.constant(0),
                Cost.difference(n, Cost.constant(2)),
                log(Cost.difference(n, Cost.sum([one, t])))
            )
        ),
        "O(n log n) tight"
    );
    // Σ (n - t) = n(n + 1)/2.
    assert.equal(
        classify(Cost.summation("t", Cost.constant(0), n, Cost.difference(n, t))),
        "O(n^2) tight"
    );
    // log(n/(t + 1)) sólo se acota por arriba con log n: Σ log(n/t) es Θ(n).
    assert.equal(
        classify(
            Cost.summation(
                "t",
                Cost.constant(0),
                n,
                log(Cost.quotient(n, Cost.sum([t, one])))
            )
        ),
        "O(n log n) upper"
    );
    // n - i² puede ser negativo: un cociente con esa resta no es Θ.
    assert.equal(
        classifier.classify(
            Cost.quotient(
                Cost.sum([
                    n,
                    Cost.product([Cost.constant(-1), Cost.power(i, Cost.constant(2))])
                ]),
                i
            ),
            { allowedSymbols: new Set(["n", "i"]) }
        ).boundKind,
        "upper"
    );
});

test("ciclos anidados con rangos dependientes obtienen su Θ", () => {
    assert.deepEqual(scenario(ORDERED_TRIPLES, "worst"), exact("O(n^3)"));
    assert.deepEqual(scenario(ORDERED_TRIPLES, "best"), exact("O(n^3)"));
    assert.deepEqual(
        scenario([
            "F(n)",
            "    c = 0",
            "    para i = 1 hasta n",
            "        para j = i hasta 2 * i",
            "            c = c + 1",
            "    retornar c"
        ], "worst"),
        exact("O(n^2)")
    );
});

test("una variable reiniciada antes del ciclo interno toma su valor de entrada", () => {
    const report = analyze([
        "CUADRATICO_LOG(n)",
        "    c = 0",
        "    para i = 1 hasta n",
        "        para j = 1 hasta n",
        "            k = n",
        "            mientras k > 1",
        "                k = Piso(k / 2)",
        "                c = c + 1",
        "    retornar c"
    ]);
    const node = report.statementsCost[0];

    // Antes el orden se expresaba con la variable local k.
    assert.equal(node.worstBigO, "O(n^2 log n)");
    assert.equal(node.scenarioAsymptoticAnalysis.confidence.worst, "exact");
});

test("un paso igual al índice externo se cuenta y el término se recorta", () => {
    const sieve = [
        "CRIBA(n)",
        "    P = []",
        "    para i = 0 hasta n",
        "        P[i] = VERDAD",
        "    para i = 2 hasta n",
        "        si P[i]",
        "            j = i * i",
        "            mientras j <= n",
        "                P[j] = FALSO",
        "                j = j + i",
        "    retornar P"
    ];

    // La tabla determina qué índices contribuyen a la suma de múltiplos.
    assert.deepEqual(
        scenario(sieve, "worst"),
        { outcome: "exact", notation: "O(n log log n)" }
    );

    // Con un índice que puede no ser positivo, el paso no acota nada.
    assert.equal(
        scenario([
            "F(n)",
            "    c = 0",
            "    para i = n bajahasta 1",
            "        j = 0",
            "        mientras j <= n",
            "            c = c + 1",
            "            j = j + i",
            "    retornar c"
        ], "worst").notation,
        "O(?)"
    );
});

test("el peor caso del montículo se acota con sumas de logaritmos", () => {
    const report = analyze([
        "HUNDIR_EN(A[], i, n)",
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
        "    retornar i",
        "HEAPSORT(A[])",
        "    n = Longitud(A)",
        "    para i = Piso(n / 2) - 1 bajahasta 0",
        "        HUNDIR_EN(A, i, n)",
        "    para fin = n - 1 bajahasta 1",
        "        t = A[0]",
        "        A[0] = A[fin]",
        "        A[fin] = t",
        "        HUNDIR_EN(A, 0, fin)",
        "    retornar A"
    ]);
    const heapsort = report.statementsCost[1];

    assert.equal(heapsort.worstBigO, "O(n log n)");
    assert.equal(
        heapsort.scenarioAsymptoticAnalysis.confidence.worst,
        "upper-bound"
    );
    assert.equal(heapsort.bestBigO, "O(n)");
});

test("el oráculo empírico confirma los tríos ordenados", async () => {
    const compiled = await compileMeasuredFunction(ORDERED_TRIPLES, "TRIOS");

    assert.equal(
        checkGrowth({
            measurements: await measureSteps(compiled, {
                sizes: [8, 16, 32, 64],
                input: size => [size]
            }),
            notation: parseAsymptoticNotation("n^3"),
            variables: size => ({ n: size }),
            direction: "tight"
        }).verdict,
        "consistent"
    );
});

function evaluateAt(expression, value) {
    switch (expression.kind) {
        case "constant":
            return expression.value;
        case "symbol":
            return value;
        case "sum":
            return expression.terms.reduce(
                (total, term) => total + evaluateAt(term, value),
                0
            );
        case "product":
            return expression.factors.reduce(
                (total, factor) => total * evaluateAt(factor, value),
                1
            );
        case "power":
            return evaluateAt(expression.base, value) **
                evaluateAt(expression.exponent, value);
        default:
            throw new Error(`Forma inesperada: ${expression.kind}`);
    }
}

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
