import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import {
    compareAbstractValues,
    createAbstractValue,
    denotesDefiniteValue,
    unknownAbstractValue
} from "../src/complex/abstract-domain/index.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import {
    analyzeRoundedAscent,
    analyzeRoundedDescent,
    comparisonGuard,
    createControlUpdateFunction,
    IntegerLoopOutcome
} from "../src/complex/iteration/IntegerProgression.js";
import { IterationAnalysisService } from "../src/complex/iteration/IterationAnalysisService.js";
import { TerminationAnalysisStatus } from "../src/complex/iteration/TerminationAnalysis.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { compileMeasuredFunction } from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";

/**
 * Cada caso declara el veredicto de terminación esperado y se contrasta con la
 * ejecución real del programa: una afirmación de no terminación exige que la
 * ejecución agote su presupuesto, y una de terminación, que regrese.
 */
const TERMINATION_CASES = Object.freeze([
    {
        name: "Piso hasta 0 termina",
        lines: ["F(n)", "    mientras n > 0", "        n = Piso(n / 10)"],
        status: TerminationAnalysisStatus.TERMINATES,
        runtime: "returned"
    },
    {
        name: "Piso con guarda >= 0 queda en el punto fijo 0",
        lines: ["F(n)", "    i = n", "    mientras i >= 0", "        i = Piso(i / 2)"],
        status: TerminationAnalysisStatus.NON_TERMINATING,
        runtime: "exhausted"
    },
    {
        name: "Redondear queda en el punto fijo 1 con guarda > 0",
        lines: ["F(n)", "    i = n", "    mientras i > 0", "        i = Redondear(i / 2)"],
        status: TerminationAnalysisStatus.NON_TERMINATING,
        runtime: "exhausted"
    },
    {
        name: "Redondear termina con guarda > 1",
        lines: ["F(n)", "    i = n", "    mientras i > 1", "        i = Redondear(i / 2)"],
        status: TerminationAnalysisStatus.TERMINATES,
        runtime: "returned"
    },
    {
        name: "Redondear con factor 3/4 queda en 2",
        lines: ["F(n)", "    i = n", "    mientras i > 1", "        i = Redondear(i * 0.75)"],
        status: TerminationAnalysisStatus.NON_TERMINATING,
        runtime: "exhausted"
    },
    {
        name: "Piso creciente con factor 1.5 se estanca en 1",
        lines: ["F(n)", "    i = 1", "    mientras i < n", "        i = Piso(i * 1.5)"],
        status: TerminationAnalysisStatus.NON_TERMINATING,
        runtime: "exhausted"
    },
    {
        name: "Piso creciente con factor 2 termina",
        lines: ["F(n)", "    i = 1", "    mientras i < n", "        i = Piso(i * 2)"],
        status: TerminationAnalysisStatus.TERMINATES,
        runtime: "returned"
    },
    {
        name: "Piso afín queda en el punto fijo 2",
        lines: ["F(n)", "    i = n", "    mientras i > 1", "        i = Piso(i / 2) + 1"],
        status: TerminationAnalysisStatus.NON_TERMINATING,
        runtime: "exhausted"
    },
    {
        name: "la división real converge a 0, que cumple > -1",
        lines: ["F(n)", "    i = n", "    mientras i > -1", "        i = i / 2"],
        status: TerminationAnalysisStatus.NON_TERMINATING,
        runtime: "exhausted"
    },
    {
        name: "dos ramas con Piso distinto terminan para cualquier elección",
        lines: [
            "F(n)",
            "    mientras n > 0",
            "        si n % 2 == 0",
            "            n = Piso(n / 2)",
            "        sino",
            "            n = Piso(n / 3)"
        ],
        status: TerminationAnalysisStatus.TERMINATES,
        runtime: "returned"
    },
    {
        name: "multiplicar desde 0 no avanza",
        lines: ["F(n)", "    i = 0", "    mientras i < n", "        i = i * 2"],
        status: TerminationAnalysisStatus.NON_TERMINATING,
        runtime: "exhausted"
    }
]);

test("la terminación de las progresiones redondeadas coincide con la ejecución real", async () => {
    for (const item of TERMINATION_CASES) {
        const ast = parse(item.lines);
        const termination =
            new IterationAnalysisService()
                .analyze(ast)
                .getTermination(loopOf(ast));
        const compiled = await compileMeasuredFunction(item.lines, "F");
        const execution = await compiled.invoke([1000], { budget: 20000 });

        assert.equal(termination.status, item.status, item.name);
        assert.equal(execution.status, item.runtime, item.name);

        if (item.status === TerminationAnalysisStatus.NON_TERMINATING) {
            assert.ok(
                termination.evidence.some(text =>
                    /^(Testigo:|El valor límite 0 cumple|El valor inicial .* no puede superar)/u.test(text)
                ),
                `${item.name}: la no terminación debe declarar su testigo.`
            );
        }
    }
});

test("dividir con Piso hasta 0 produce un orden logarítmico sin suponer positividad", () => {
    for (const lines of [
        ["F(n)", "    c = 0", "    mientras n > 0", "        n = Piso(n / 10)", "        c = c + 1"],
        ["F(n)", "    i = n", "    mientras i > 0", "        i = Piso(i / 2)"]
    ]) {
        const worst = coverage(lines, "worst");

        assert.notEqual(worst.outcome, "non-terminating");
        assert.deepEqual(worst.notation, ["O(log n)"]);
        assert.equal(
            worst.functions[0].scenarios.worst.conditions
                .some(condition => /positivos/u.test(condition)),
            false
        );
    }
});

test("la división real hasta 0 queda sin conclusión en lugar de declararse infinita", () => {
    const ast = parse([
        "F(n)",
        "    i = n",
        "    mientras i > 0",
        "        i = i / 2"
    ]);
    const analysis =
        new IterationAnalysisService()
            .analyze(ast)
            .get(loopOf(ast));

    assert.equal(analysis.code, "CLRS_ITERATION_LIMIT_UNREACHABLE");
    assert.equal(
        analysis.termination.status,
        TerminationAnalysisStatus.UNKNOWN
    );
});

test("las formas equivalentes de una misma actualización entera dan el mismo resultado", () => {
    const forms = [
        "Piso(i / 2)",
        "Piso(i * 0.5)",
        "Piso(0.5 * i)",
        "Piso((i) / 2)"
    ];
    const notations = forms.map(update =>
        coverage(
            ["F(n)", "    i = n", "    mientras i > 0", `        i = ${update}`],
            "worst"
        ).notation
    );
    const renamed = coverage(
        ["F(m)", "    k = m", "    mientras k > 0", "        k = Piso(k / 2)"],
        "worst"
    ).notation;

    for (const notation of notations) {
        assert.deepEqual(notation, ["O(log n)"]);
    }

    assert.deepEqual(renamed, ["O(log m)"]);
});

test("la región pequeña decide terminación, punto fijo o abstención", () => {
    const i = Cost.symbol("i");
    const floorOf = (numerator, denominator) =>
        Cost.call("Piso", [Cost.quotient(numerator, Cost.constant(denominator))]);
    const describe = (...expressions) =>
        createControlUpdateFunction(expressions, "i");
    const descent = (update, operator, bound) =>
        analyzeRoundedDescent({
            updates: update.updates,
            guard: comparisonGuard(operator, bound)
        }).outcome;
    const plusOne = describe(Cost.sum([floorOf(i, 2), Cost.constant(1)]));

    assert.equal(plusOne.apply(9), 5);
    assert.deepEqual(
        { ...plusOne.updates[0].envelope },
        { slope: 0.5, low: 0, high: 1, monotone: true, integerValued: true }
    );
    // Piso(i / 2) + 1 tiene el punto fijo 2.
    assert.equal(descent(plusOne, ">", 1), IntegerLoopOutcome.NON_TERMINATING);
    assert.equal(descent(plusOne, ">", 2), IntegerLoopOutcome.TERMINATES);
    // Una composición anidada se acota con su envolvente afín.
    assert.equal(
        descent(describe(floorOf(floorOf(i, 2), 2)), ">", 1),
        IntegerLoopOutcome.TERMINATES
    );
    // Una pendiente casi 1 exige una región demasiado grande: no se concluye.
    assert.equal(
        descent(
            describe(Cost.sum([
                Cost.call("Piso", [Cost.product([Cost.constant(0.99999), i])]),
                Cost.constant(1)
            ])),
            ">",
            0
        ),
        IntegerLoopOutcome.UNDECIDED
    );
    assert.equal(
        analyzeRoundedAscent({
            updates: describe(
                Cost.call("Redondear", [Cost.product([Cost.constant(1.5), i])])
            ).updates,
            start: 1
        }).outcome,
        IntegerLoopOutcome.TERMINATES
    );

    // Varios caminos: cualquiera puede aplicarse en cada iteración.
    const branching = describe(floorOf(i, 2), floorOf(i, 3));

    assert.equal(branching.apply, null);
    assert.equal(branching.updates.length, 2);
    assert.equal(descent(branching, ">", 0), IntegerLoopOutcome.TERMINATES);
    assert.equal(
        descent(
            describe(floorOf(i, 2), Cost.sum([floorOf(i, 2), Cost.constant(1)])),
            ">",
            1
        ),
        IntegerLoopOutcome.UNDECIDED,
        "Si un camino puede repetir un valor, la terminación depende de los datos."
    );
});

test("dos valores desconocidos u opacos no se consideran iguales", () => {
    const unknown = () => unknownAbstractValue();
    const random = () => createAbstractValue({
        expression: Cost.call("Aleatorio", [Cost.constant(1), Cost.constant(10)])
    });
    const symbol = () => createAbstractValue({ expression: Cost.symbol("n") });

    assert.equal(compareAbstractValues(unknown(), unknown(), "=="), null);
    assert.equal(compareAbstractValues(unknown(), unknown(), "!="), null);
    assert.equal(compareAbstractValues(random(), random(), "=="), null);
    assert.equal(compareAbstractValues(symbol(), symbol(), "=="), true);
    assert.equal(denotesDefiniteValue(Cost.call("Piso", [Cost.symbol("n")])), true);
    assert.equal(denotesDefiniteValue(Cost.call("PROPIA", [Cost.symbol("n")])), false);
});

test("comparar dos lecturas de un arreglo no elimina caminos reales", async () => {
    const duplicates = [
        "HAY_DUPLICADOS(A[])",
        "    n = Longitud(A)",
        "    para i = 0 hasta n - 1",
        "        para j = i + 1 hasta n - 1",
        "            si A[i] == A[j]",
        "                retornar VERDAD",
        "    retornar FALSO"
    ];
    const guardedLoop = [
        "F(A[], n)",
        "    si A[0] != A[1]",
        "        para i = 1 hasta n",
        "            escribir i",
        "    retornar 0"
    ];

    assert.deepEqual(coverage(duplicates, "worst").notation, ["O(n^2)"]);
    assert.deepEqual(coverage(guardedLoop, "worst").notation, ["O(n)"]);

    // Contraste empírico: sin duplicados el ciclo interno recorre todo.
    const compiled = await compileMeasuredFunction(duplicates, "HAY_DUPLICADOS");
    const small = await compiled.invoke([Array.from({ length: 16 }, (_, i) => i)]);
    const large = await compiled.invoke([Array.from({ length: 64 }, (_, i) => i)]);

    assert.ok(large.steps / small.steps > 12);
});

test("una recursión que divide con Piso alcanza exactamente el caso base 0", () => {
    const [third, halves, power] = analyze([
        "TERCIOS(n)",
        "    si n == 0",
        "        retornar 0",
        "    retornar TERCIOS(Piso(n / 3)) + 1",
        "MITADES(n)",
        "    si n == 0",
        "        retornar 0",
        "    retornar MITADES(Piso(n / 2)) + MITADES(Piso(n / 2))",
        "POTENCIA(x, n)",
        "    si n == 0",
        "        retornar 1",
        "    z = POTENCIA(x, Piso(n / 2))",
        "    si n % 2 == 0",
        "        retornar z * z",
        "    retornar x * z * z"
    ]).statementsCost;

    assert.equal(third.worstBigO, "O(log n)");
    assert.equal(halves.worstBigO, "O(n)");
    assert.equal(power.worstBigO, "O(log n)");

    for (const node of [third, halves, power]) {
        assert.equal(
            node.recurrenceScenarioProfile.boundaryCompatible,
            true
        );
    }
});

test("la frontera exacta sigue rechazando saltos y residuos imposibles", () => {
    const [skipped, real, impossible] = analyze([
        "TRES(n)",
        "    si n == 3",
        "        retornar 0",
        "    retornar TRES(Piso(n / 2))",
        "REAL(n)",
        "    si n == 0",
        "        retornar 0",
        "    retornar REAL(n / 2)",
        "IMPOSIBLE(n)",
        "    si n == 0",
        "        retornar 0",
        "    si n % 2 == 5",
        "        retornar IMPOSIBLE(Piso(n / 2))",
        "    retornar 1"
    ]).statementsCost;

    for (const node of [skipped, real]) {
        assert.equal(node.worstBigO, "O(?)");
        assert.equal(
            node.recurrenceAnalysis.code,
            "CLRS_RECURRENCE_BASE_LATTICE_UNPROVEN"
        );
    }

    // Un residuo fuera de rango no vuelve alcanzable la rama recursiva.
    assert.equal(impossible.worstBigO, "O(?)");
});

function parse(lines) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    return ast;
}

function analyze(lines) {
    return new CostAnalysisVisitor().costAnalysis(parse(lines));
}

function coverage(lines, scenario) {
    return summarizeComplexityCoverage({
        report: analyze(lines),
        scenario
    });
}

function loopOf(ast) {
    return ast.statements[0].body.statements.find(statement =>
        statement.type === "WhileStatement"
    );
}
