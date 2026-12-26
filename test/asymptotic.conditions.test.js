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
import { analyzeAsymptoticConditions } from "../src/complex/asymptotic/ConditionAnalysis.js";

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
    // La alternativa m + k no es un monomio: conservar la región explícita.
    const costReport =
        new CompilationService()
            .analyzeSource([
                "incluir \"clrs.lib.std\"",
                "MINIMO(n, m, k)",
                "    c = 0",
                "    para i = 1 hasta Minimo(n, m + k)",
                "        c = c + 1",
                "    retornar c"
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
        "O(n)"
    );
    assert.deepEqual(
        functionReport.worst.asymptotic.conditions,
        ["k + m - n >= 0"]
    );
    assert.deepEqual(
        functionReport.worst.reasons,
        []
    );
});

test("un costo que depende de una variable local sin valor conocido no tiene orden", () => {
    // `k` se lee: no es una medida de la entrada aunque se llame como una.
    // Antes se aceptaba O(log k) condicionado a k > 1.
    for (const lines of [
        [
            "incluir \"clrs.lib.std\"",
            "LOGARITMICA(n)",
            "    k = 0",
            "    leer k",
            "    mientras k > 1",
            "        k = Piso(k / 2)"
        ],
        [
            "G(m)",
            "    para i = 1 hasta m",
            "        escribir i",
            "F(n)",
            "    k = 0",
            "    leer k",
            "    G(k)",
            "    para i = 1 hasta n",
            "        escribir i"
        ]
    ]) {
        const report =
            new ComplexityReportBuilder()
                .build(
                    new CompilationService()
                        .analyzeSource(lines.join("\n"))
                );
        const scenario = report.functions.at(-1).worst;

        assert.equal(scenario.asymptotic.notation, "O(?)", lines.join("\n"));
        assert.equal(
            scenario.asymptotic.code,
            "CLRS_ASYMPTOTIC_INTERNAL_SYMBOL_UNRESOLVED",
            lines.join("\n")
        );
    }

    // Una variable local con valor conocido sí se resuelve.
    const resolved = new ComplexityReportBuilder().build(
        new CompilationService().analyzeSource([
            "H(n)",
            "    x = n - 1",
            "    para i = 1 hasta x",
            "        escribir i"
        ].join("\n"))
    );

    assert.equal(resolved.functions[0].worst.asymptotic.notation, "O(n)");
});

test("las condiciones de dominio sobre las medidas de entrada valen a escala", () => {
    for (const lines of [
        [
            "incluir \"clrs.lib.std\"",
            "LOGARITMICA(n)",
            "    i = n",
            "    mientras i > 1",
            "        i = Piso(i / 2)"
        ],
        [
            "incluir \"clrs.lib.std\"",
            "BUSCA(A[], x)",
            "    p = 0",
            "    r = Longitud(A) - 1",
            "    mientras p <= r",
            "        q = Piso((p + r) / 2)",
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

        assert.equal(worst.status, "known", lines.join("\n"));
        assert.equal(worst.asymptotic.notation, "O(log n)", lines.join("\n"));
        assert.deepEqual(worst.asymptotic.conditions, [], lines.join("\n"));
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
    // Lo que vale para todo índice desde 0 no es una condición del resultado:
    // el lector no conoce ese índice.
    for (const divisor of [
        Cost.sum([i, Cost.constant(1)]),
        Cost.sum([Cost.product([Cost.constant(2), i]), Cost.constant(1)]),
        Cost.sum([Cost.power(Cost.constant(2), i), Cost.constant(1)])
    ]) {
        assert.deepEqual(
            conditions(Cost.summation("i", Cost.constant(0), n, Cost.quotient(n, divisor)), ["n"]),
            []
        );
    }

    assert.deepEqual(
        conditions(Cost.summation("i", Cost.constant(0), n, Cost.quotient(n, i)), ["n"]),
        ["i != 0"]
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
