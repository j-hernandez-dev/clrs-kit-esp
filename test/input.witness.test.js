import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import {
    analyzeFunctionInputs,
    createInputWitnessOracles
} from "../src/complex/scenario/InputWitness.js";
import {
    FactContext,
    subtractAffine,
    toAffine
} from "../src/complex/scenario/FactContext.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { parseAsymptoticNotation } from "./support/AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";

const INSERTION = [
    "INSERCION(A[])",
    "    para j = 1 hasta LONG(A) - 1",
    "        clave = A[j]",
    "        i = j - 1",
    "        mientras i >= 0 y A[i] > clave",
    "            A[i + 1] = A[i]",
    "            i = i - 1",
    "        A[i + 1] = clave",
    "    retornar A"
];
const LINEAR_SEARCH = [
    "BUSCA(A[], x)",
    "    para i = 0 hasta LONG(A) - 1",
    "        si A[i] == x",
    "            retornar i",
    "    retornar -1"
];
const PALINDROME = [
    "ES_PALINDROMO(A[])",
    "    i = 0",
    "    j = LONG(A) - 1",
    "    mientras i < j",
    "        si A[i] != A[j]",
    "            retornar FALSO",
    "        i = i + 1",
    "        j = j - 1",
    "    retornar VERDAD"
];
const IS_SORTED = [
    "ESTA_ORDENADO(A[])",
    "    para i = 1 hasta LONG(A) - 1",
    "        si A[i - 1] > A[i]",
    "            retornar FALSO",
    "    retornar VERDAD"
];
const HAS_DUPLICATES = [
    "HAY_DUPLICADOS(A[])",
    "    n = LONG(A)",
    "    para i = 0 hasta n - 1",
    "        para j = i + 1 hasta n - 1",
    "            si A[i] == A[j]",
    "                retornar VERDAD",
    "    retornar FALSO"
];

test("el análisis de entradas separa valores copiados, escalares libres y medidas", () => {
    const facts = analyzeFunctionInputs(parse([
        "G(A[])",
        "    retornar A",
        "F(A[], B[], x, n, usar)",
        "    t = A[0]",
        "    A[1] = t",
        "    P = []",
        "    P[0] = VERDAD",
        "    B[0] = A[0] + 1",
        "    para i = 0 hasta n - 1",
        "        si A[i] == x y usar",
        "            escribir x",
        "    G(A)"
    ]).statements[1]);

    // A se copia, pero se pasa a otra función: podría recibir otros valores.
    assert.deepEqual([...facts.poolArrays].sort(), []);
    assert.deepEqual([...facts.poolVariables], []);
    assert.deepEqual([...facts.freeScalars], []);
    assert.deepEqual([...facts.freeFlags], ["usar"]);
    assert.deepEqual([...facts.sizeParameters].sort(), ["n", "x"]);

    const pure = analyzeFunctionInputs(parse(INSERTION).statements[0]);

    assert.deepEqual([...pure.poolArrays], ["A"]);
    assert.deepEqual([...pure.poolVariables], ["clave"]);
    // INSERCION escribe A: sus elementos no conservan un orden por posición.
    assert.deepEqual([...pure.readOnlyArrays], []);

    const readOnly = analyzeFunctionInputs(parse([
        "F(A[], B[], C[])",
        "    D = B",
        "    C[0] = A[0]",
        "    retornar A[1]"
    ]).statements[0]);

    // B tiene un alias y C se escribe; sólo A se lee.
    assert.deepEqual([...readOnly.readOnlyArrays], ["A"]);
});

test("el contexto de hechos decide con definiciones, guardas y medidas a escala", () => {
    const isMeasure = name => name === "LONG(A)";
    const affine = text => toAffine(expression(text));
    const context = FactContext.empty()
        .assign(expression("n"), expression("LONG(A)"))
        .assign(expression("i"), expression("0"));

    // n = LONG(A) e i = 0: `i < n - 1` vale para entradas grandes.
    assert.equal(
        context.decide("<", subtractAffine(affine("i"), affine("n - 1")), isMeasure),
        true
    );

    const guarded = FactContext.empty().assume(expression("i < j"));

    assert.equal(guarded.decide("!=", affine("i - j"), isMeasure), true);
    assert.equal(guarded.decide("<=", affine("i - j"), isMeasure), true);
    assert.equal(guarded.decide("<", affine("i + 1 - j"), isMeasure), null);

    // Asignar una variable elimina los hechos que la mencionan.
    const moved = guarded.assign(expression("i"), expression("i + 1"));

    assert.equal(moved.decide("!=", affine("i - j"), isMeasure), null);

    // Una negación aporta el hecho complementario.
    const negated = FactContext.empty().assume(expression("no (j <= i)"));

    assert.equal(negated.decide(">", affine("j - i"), isMeasure), true);
});

test("los testigos ordenados comparan elementos por la posición de sus índices", () => {
    const declaration = parse([
        "F(A[])",
        "    n = LONG(A)",
        "    para i = 1 hasta n - 1",
        "        si A[i - 1] > A[i]",
        "            escribir 1",
        "        si A[i] == A[n - 1]",
        "            escribir 2",
        "        si A[i] > 3",
        "            escribir 3"
    ]).statements[0];
    const conditions = declaration.body.statements[1].body.statements
        .map(statement => statement.condition);
    const oracles = Object.fromEntries(
        createInputWitnessOracles(declaration)
            .map(oracle => [oracle.id, oracle])
    );
    const inLoop = FactContext.empty()
        .assume(expression("i >= 1"))
        .assume(expression("i <= n - 1"));
    const evaluate = (id, context) =>
        conditions.map(condition =>
            oracles[id].evaluate(condition, context)
        );

    assert.deepEqual(
        evaluate("orden-ascendente", inLoop),
        [false, null, true]
    );
    assert.deepEqual(
        evaluate("orden-descendente", inLoop),
        [true, null, true]
    );
    // Con `i < n - 1` los índices de la segunda comparación difieren.
    assert.deepEqual(
        evaluate(
            "orden-ascendente",
            inLoop.assume(expression("i < n - 1"))
        ),
        [false, false, true]
    );
});

test("palíndromo, comprobación de orden y duplicados obtienen Θ con testigos ordenados", () => {
    for (const [lines, best, worst] of [
        [PALINDROME, "O(1)", "O(n)"],
        [IS_SORTED, "O(1)", "O(n)"],
        [HAS_DUPLICATES, "O(1)", "O(n^2)"]
    ]) {
        assert.deepEqual(
            scenario(lines, "best"),
            { outcome: "exact", notation: best },
            lines[0]
        );
        assert.deepEqual(
            scenario(lines, "worst"),
            { outcome: "exact", notation: worst },
            lines[0]
        );
    }
});

test("los testigos ordenados no se usan cuando los hechos no alcanzan", () => {
    // El ciclo interno empieza en i: A[i] == A[j] es verdadera en su primera
    // vuelta, así que el peor caso real es Θ(1) y no puede afirmarse Θ(n²).
    assert.notDeepEqual(
        scenario([
            "F(A[])",
            "    n = LONG(A)",
            "    para i = 0 hasta n - 1",
            "        para j = i hasta n - 1",
            "            si A[i] == A[j]",
            "                retornar 1",
            "    retornar 0"
        ], "worst"),
        { outcome: "exact", notation: "O(n^2)" }
    );

    // Copiar elementos rompe el orden por posición: no hay mejor caso Θ(1).
    for (const lines of [
        [
            "F(A[])",
            "    para i = 1 hasta LONG(A) - 1",
            "        A[i] = A[i - 1]",
            "        si A[i - 1] > A[i]",
            "            retornar 1",
            "    retornar 0"
        ],
        [
            "F(A[])",
            "    B = A",
            "    B[0] = 5",
            "    para i = 1 hasta LONG(A) - 1",
            "        si A[i - 1] > A[i]",
            "            retornar 1",
            "    retornar 0"
        ]
    ]) {
        assert.deepEqual(
            scenario(lines, "best"),
            { outcome: "upper-bound", notation: "O(n)" },
            lines[2]
        );
    }

    // i avanza antes de comparar: en la primera vuelta i = 1 y j = n - 1
    // difieren, pero en general no se sabe si i < j.
    assert.deepEqual(
        scenario([
            "F(A[])",
            "    i = 0",
            "    j = LONG(A) - 1",
            "    mientras i < j",
            "        i = i + 1",
            "        si A[i] != A[j]",
            "            retornar 1",
            "        j = j - 1",
            "    retornar 0"
        ], "worst"),
        { outcome: "exact", notation: "O(n)" }
    );
});

test("cada testigo decide las comparaciones que controla y deja el resto abiertas", () => {
    const declaration = parse([
        "F(A[], x, z, n)",
        "    clave = A[0]",
        "    para i = 0 hasta n - 1",
        "        si A[i] > clave",
        "            escribir 1",
        "        si A[i] == x",
        "            escribir 2",
        "        si n > 0",
        "            escribir 3",
        "        si i < n",
        "            escribir 4",
        "        si A[i] + 1 > z",
        "            escribir 5"
    ]).statements[0];
    const conditions = declaration.body.statements[1].body.statements
        .map(statement => statement.condition);
    const oracles = createInputWitnessOracles(declaration);
    const table = Object.fromEntries(
        oracles.map(oracle => [
            oracle.id,
            conditions.map(condition => oracle.evaluate(condition))
        ])
    );

    // Sin testigo sólo se decide lo que vale a escala.
    assert.deepEqual(table.none, [null, null, true, null, null]);
    assert.deepEqual(
        table["pool-alto-escalar-igual"],
        [false, true, true, null, null]
    );
    assert.deepEqual(
        table["pool-alto-escalar-mayor"],
        [false, false, true, null, null]
    );
});

test("la búsqueda lineal obtiene Θ(1) y Θ(n) con entradas testigo", () => {
    for (const lines of [
        LINEAR_SEARCH,
        // Metamórficas: operandos invertidos y guarda compuesta.
        [
            "BUSCA(A[], x)",
            "    para i = 0 hasta LONG(A) - 1",
            "        si x == A[i]",
            "            retornar i",
            "    retornar -1"
        ],
        [
            "BUSCA(A[], x)",
            "    i = 0",
            "    mientras i < LONG(A) y A[i] != x",
            "        i = i + 1",
            "    retornar i"
        ]
    ]) {
        const best = scenario(lines, "best");
        const worst = scenario(lines, "worst");

        assert.equal(best.outcome, "exact", lines[2]);
        assert.equal(best.notation, "O(1)", lines[2]);
        assert.equal(worst.outcome, "exact", lines[2]);
        assert.equal(worst.notation, "O(n)", lines[2]);
    }
});

test("inserción: mejor caso Θ(n) demostrado y peor caso sólo acotado", () => {
    const best = scenario(INSERTION, "best");
    const worst = scenario(INSERTION, "worst");

    assert.equal(best.outcome, "exact");
    assert.equal(best.notation, "O(n)");
    // El peor caso necesita un testigo de orden; no se afirma Θ(n²).
    assert.equal(worst.outcome, "upper-bound");
    assert.equal(worst.notation, "O(n^2)");
});

test("una condición sobre datos que calcula el algoritmo no permite elegir la rama barata", () => {
    const best = scenario([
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
    ], "best");

    // Antes se afirmaba O(n) eligiendo nunca marcar múltiplos. Ahora sólo se
    // comunica la cota inferior Ω(n) de toda ejecución.
    assert.equal(best.outcome, "lower-bound");
    assert.equal(best.notation, "O(n)");
});

test("la bandera de una pasada sin intercambios da el mejor caso de burbuja", () => {
    const best = scenario([
        "BURBUJA(A[])",
        "    n = LONG(A)",
        "    cambio = VERDAD",
        "    mientras cambio",
        "        cambio = FALSO",
        "        para j = 0 hasta n - 2",
        "            si A[j] > A[j + 1]",
        "                t = A[j]",
        "                A[j] = A[j + 1]",
        "                A[j + 1] = t",
        "                cambio = VERDAD",
        "    retornar A"
    ], "best");

    assert.equal(best.outcome, "exact");
    assert.equal(best.notation, "O(n)");
});

test("una función que llama a otra usa sólo su cota inferior demostrada", () => {
    const report = analyze([
        ...INSERTION,
        "REPITE(A[])",
        "    para k = 1 hasta LONG(A)",
        "        INSERCION(A)"
    ]);
    const caller = summarizeComplexityCoverage({
        report,
        functionName: "REPITE",
        scenario: "best"
    });

    // Cada llamada cuesta al menos Θ(n) (mejor caso demostrado de INSERCION).
    assert.equal(caller.outcome, "exact");
    assert.deepEqual(caller.notation, ["O(n^2)"]);
});

test("el oráculo empírico confirma los testigos constantes", async () => {
    const constant = size => [Array.from({ length: size }, () => 7)];
    const sizes = [16, 64, 256];
    const insertion = await compileMeasuredFunction(INSERTION, "INSERCION");
    const search = await compileMeasuredFunction(LINEAR_SEARCH, "BUSCA");
    const growth = (measurements, notation) =>
        checkGrowth({
            measurements,
            notation: parseAsymptoticNotation(notation),
            variables: size => ({ n: size }),
            direction: "tight"
        }).verdict;

    assert.equal(
        growth(await measureSteps(insertion, { sizes, input: constant }), "n"),
        "consistent"
    );
    assert.equal(
        growth(
            await measureSteps(search, {
                sizes,
                input: size => [...constant(size), 7]
            }),
            "1"
        ),
        "consistent"
    );
    assert.equal(
        growth(
            await measureSteps(search, {
                sizes,
                input: size => [...constant(size), 8]
            }),
            "n"
        ),
        "consistent"
    );
});

test("el oráculo empírico confirma los testigos ordenados", async () => {
    const sizes = [16, 64, 256];
    const ascending = size => [Array.from({ length: size }, (_, k) => k)];
    const descending = size => [
        Array.from({ length: size }, (_, k) => size - k)
    ];
    const growth = async (lines, input, notation) =>
        checkGrowth({
            measurements: await measureSteps(
                await compileMeasuredFunction(lines, lines[0].split("(")[0]),
                { sizes, input }
            ),
            notation: parseAsymptoticNotation(notation),
            variables: size => ({ n: size }),
            direction: "tight"
        }).verdict;

    assert.equal(await growth(IS_SORTED, descending, "1"), "consistent");
    assert.equal(await growth(PALINDROME, ascending, "1"), "consistent");
    assert.equal(await growth(HAS_DUPLICATES, ascending, "n^2"), "consistent");
});

function expression(text) {
    const { ast } = parseSource(`F(A[])\n    x = ${text}`);

    return ast.statements[0].body.statements[0].right;
}

function parse(lines) {
    const { ast } = parseSource(lines.join("\n"));

    new SemanticAnalyzer().analyze(ast);

    return ast;
}

function analyze(lines) {
    return new CostAnalysisVisitor().costAnalysis(parse(lines));
}

function scenario(lines, name) {
    const summary = summarizeComplexityCoverage({
        report: analyze(lines),
        scenario: name
    });
    const details = summary.functions[0].scenarios[name];

    return {
        outcome: details.outcome,
        notation: details.notation
    };
}
