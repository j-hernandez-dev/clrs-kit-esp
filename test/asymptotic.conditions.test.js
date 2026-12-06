import test from "node:test";
import assert from "node:assert/strict";

import {
    CostExpressionFactory as Cost
} from "../src/complex/algebra/CostExpressionFactory.js";
import {
    AsymptoticAnalysisStatus,
    createAsymptoticAnalysis
} from "../src/complex/asymptotic/AsymptoticAnalysis.js";
import {
    AsymptoticConditionKind,
    analyzeAsymptoticConditions,
    createAsymptoticCondition
} from "../src/complex/asymptotic/AsymptoticCondition.js";
import {
    AsymptoticClassifier
} from "../src/complex/asymptotic/AsymptoticClassifier.js";
import {
    CompilationService
} from "../src/compiler/services/CompilationService.js";
import {
    ComplexityReportBuilder
} from "../src/complex/report/ComplexityReportBuilder.js";

const N = Cost.symbol("n");

test("conserva órdenes demostrables bajo condiciones asintóticas", () => {
    const expression =
        Cost.logarithm(N);
    const analysis =
        analyzeConditioned(expression);

    assert.equal(
        analysis.notation,
        "O(log n)"
    );
    assert.equal(
        analysis.status,
        AsymptoticAnalysisStatus
            .CONDITIONAL
    );
    assert.deepEqual(
        analysis.assumptions,
        ["n > 1"]
    );
    assert.equal(
        analysis.code,
        null
    );
});

test("descarga condiciones explícitas y hechos constantes", () => {
    const explicit =
        createAsymptoticCondition(
            AsymptoticConditionKind
                .GREATER_THAN_ONE,
            N
        );
    const fromContext =
        analyzeConditioned(
            Cost.logarithm(N),
            {
                asymptoticConditions: [explicit]
            }
        );
    const constant =
        analyzeConditioned(
            Cost.logarithm(
                Cost.constant(8)
            )
        );

    assert.equal(
        fromContext.status,
        AsymptoticAnalysisStatus
            .DETERMINED
    );
    assert.deepEqual(
        fromContext.assumptions,
        []
    );
    assert.equal(
        constant.status,
        AsymptoticAnalysisStatus
            .DETERMINED
    );
});

test("preserva cocientes y potencias inversas como órdenes condicionados", () => {
    const quotient =
        analyzeConditioned(
            Cost.quotient(
                N,
                Cost.symbol("m")
            )
        );
    const inverse =
        analyzeConditioned(
            Cost.power(
                N,
                Cost.constant(-1)
            )
        );

    assert.equal(
        quotient.notation,
        "O(n m^-1)"
    );
    assert.deepEqual(
        quotient.assumptions,
        ["m != 0"]
    );
    assert.equal(
        inverse.notation,
        "O(n^-1)"
    );
    assert.deepEqual(
        inverse.assumptions,
        ["n != 0"]
    );
});

test("el informe muestra órdenes condicionados sin convertirlos en O(?)", () => {
    // Un valor leído no es una medida de entrada: que crezca no se deduce
    // del tamaño, así que `k > 1` sigue siendo una condición.
    const costReport =
        new CompilationService()
            .analyzeSource([
                "LOGARITMICA(n)",
                "    leer k",
                "    mientras k > 1",
                "        k = PISO(k / 2)"
            ].join("\n"));
    const report =
        new ComplexityReportBuilder()
            .build(costReport);
    const functionReport =
        report.functions[0];

    assert.equal(
        report.status,
        "conditional"
    );
    assert.equal(
        functionReport.status,
        "conditional"
    );
    assert.equal(
        functionReport.worst.status,
        "conditional"
    );
    assert.equal(
        functionReport.worst.asymptotic.notation,
        "O(log k)"
    );
    assert.deepEqual(
        functionReport.worst.asymptotic.conditions,
        ["k > 1"]
    );
    assert.deepEqual(
        functionReport.worst.reasons,
        []
    );
});

test("las condiciones de dominio sobre las medidas de entrada valen a escala", () => {
    for (const lines of [
        [
            "LOGARITMICA(n)",
            "    i = n",
            "    mientras i > 1",
            "        i = PISO(i / 2)"
        ],
        [
            "BUSCA(A[], x)",
            "    p = 0",
            "    r = LONG(A) - 1",
            "    mientras p <= r",
            "        q = PISO((p + r) / 2)",
            "        si A[q] < x",
            "            p = q + 1",
            "        sino",
            "            r = q - 1"
        ]
    ]) {
        const report =
            new ComplexityReportBuilder()
                .build(
                    new CompilationService()
                        .analyzeSource(lines.join("\n"))
                );
        const worst = report.functions[0].worst;

        assert.equal(worst.status, "known", lines[0]);
        assert.equal(worst.asymptotic.notation, "O(log n)", lines[0]);
        assert.deepEqual(worst.asymptotic.conditions, [], lines[0]);
    }
});

test("una condición sobre un índice de sumatoria no se descarga a escala", () => {
    const n = Cost.symbol("n");
    const m = Cost.symbol("m");
    const i = Cost.symbol("i");
    const log = argument => Cost.logarithm(argument, Cost.constant(2));
    const classifier = new AsymptoticClassifier();
    const conditions = (expression, names) => {
        const context = {
            allowedSymbols: new Set(names),
            scaleSymbols: new Set(names)
        };

        return analyzeAsymptoticConditions(expression, {
            ...context,
            classifyAtScale: item => classifier.classify(item, context)
        }).assumptions;
    };

    // Fuera de la suma, n > 1 vale para n grande.
    assert.deepEqual(conditions(log(n), ["n"]), []);
    // Dentro de Σ_{i=0}^{n}, i recorre valores pequeños: log i > 1 no vale
    // para i = 0, aunque `i` coincida con el nombre de un parámetro.
    assert.deepEqual(
        conditions(
            Cost.summation("i", Cost.constant(0), n, log(i)),
            ["n", "i"]
        ),
        ["i > 1"]
    );
    // n/m no crece necesariamente cuando n y m crecen a la vez, y una resta
    // de medidas puede ser negativa.
    assert.deepEqual(conditions(log(Cost.quotient(n, m)), ["n", "m"]), ["n / m > 1"]);
    assert.deepEqual(conditions(log(Cost.difference(n, m)), ["n", "m"]), ["n - m > 1"]);
    // Sin medidas declaradas no se descarga nada.
    assert.deepEqual(conditions(log(n), []), ["n > 1"]);
});

function analyzeConditioned(expression, context = {}) {
    const classifier =
        new AsymptoticClassifier();
    const conditions =
        analyzeAsymptoticConditions(
            expression,
            context
        );

    return createAsymptoticAnalysis(
        classifier.classify(
            expression,
            context
        ),
        null,
        {
            conditions:
                conditions.conditions
        }
    );
}
