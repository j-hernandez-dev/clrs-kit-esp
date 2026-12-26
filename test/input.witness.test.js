import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "./support/ComplexityCoverage.js";
import { createInputWitnessOracles } from "../src/complex/scenario/InputWitness.js";
import { FactContext } from "../src/complex/scenario/FactContext.js";
import { createFactEnvironment } from "../src/complex/scenario/FactTransfer.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { parseAsymptoticNotation } from "./support/AsymptoticNotation.js";
import {
    checkGrowth,
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";
import { factKey } from "../src/complex/scenario/Facts.js";
import { subtractAffine } from "../src/complex/algebra/AffineForm.js";
import { toAffine } from "../src/complex/scenario/AffineReading.js";
import { analyzeFunctionInputs } from "../src/complex/scenario/FunctionInputs.js";

const INSERTION = [
    "INSERCION(A[])",
    "    para j = 1 hasta Longitud(A) - 1",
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
    "    para i = 0 hasta Longitud(A) - 1",
    "        si A[i] == x",
    "            retornar i",
    "    retornar -1"
];
const PALINDROME = [
    "ES_PALINDROMO(A[])",
    "    i = 0",
    "    j = Longitud(A) - 1",
    "    mientras i < j",
    "        si A[i] != A[j]",
    "            retornar FALSO",
    "        i = i + 1",
    "        j = j - 1",
    "    retornar VERDAD"
];
const IS_SORTED = [
    "ESTA_ORDENADO(A[])",
    "    para i = 1 hasta Longitud(A) - 1",
    "        si A[i - 1] > A[i]",
    "            retornar FALSO",
    "    retornar VERDAD"
];
const HAS_DUPLICATES = [
    "HAY_DUPLICADOS(A[])",
    "    n = Longitud(A)",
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
    // Sólo n acota un ciclo: x se compara y se escribe, pero no es un tamaño.
    assert.deepEqual([...facts.sizeParameters].sort(), ["n"]);
    assert.deepEqual([...facts.valueParameters].sort(), ["x"]);

    const pure = analyzeFunctionInputs(parse(INSERTION).statements[0]);

    assert.deepEqual([...pure.poolArrays], ["A"]);
    assert.deepEqual([...pure.poolVariables], ["clave"]);
    // INSERCION escribe elementos de A: el contexto sigue sus orígenes.
    assert.deepEqual([...pure.orderedArrays], ["A"]);

    const ordered = analyzeFunctionInputs(parse([
        "F(A[], B[], C[], E[])",
        "    D = B",
        "    C[0] = A[0]",
        "    G(E)",
        "    retornar A[Longitud(B)]",
        "G(X[])",
        "    retornar X"
    ]).statements[0]);

    // B tiene un alias y E se pasa a otra función: pueden cambiar sin que el
    // contexto lo vea. C sólo recibe escrituras de elementos.
    assert.deepEqual([...ordered.orderedArrays], ["A", "C"]);
});

test("el contexto de hechos decide con definiciones, guardas y medidas a escala", () => {
    const isMeasure = name => name === "Longitud(A)";
    const affine = text => toAffine(expression(text));
    const context = FactContext.empty()
        .assign(expression("n"), expression("Longitud(A)"))
        .assign(expression("i"), expression("0"));

    // n = Longitud(A) e i = 0: `i < n - 1` vale para entradas grandes.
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
        "    n = Longitud(A)",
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
        .withIdentity(["A"])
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
            "    n = Longitud(A)",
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
            "    para i = 1 hasta Longitud(A) - 1",
            "        A[i] = A[i - 1]",
            "        si A[i - 1] > A[i]",
            "            retornar 1",
            "    retornar 0"
        ],
        [
            "F(A[])",
            "    B = A",
            "    B[0] = 5",
            "    para i = 1 hasta Longitud(A) - 1",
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
            "    j = Longitud(A) - 1",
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
            "    para i = 0 hasta Longitud(A) - 1",
            "        si x == A[i]",
            "            retornar i",
            "    retornar -1"
        ],
        [
            "BUSCA(A[], x)",
            "    i = 0",
            "    mientras i < Longitud(A) y A[i] != x",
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

test("inserción: mejor caso Θ(n) y peor caso Θ(n²) con el testigo descendente", () => {
    const best = scenario(INSERTION, "best");
    const worst = scenario(INSERTION, "worst");

    assert.equal(best.outcome, "exact");
    assert.equal(best.notation, "O(n)");
    // El prefijo [0, j - 1] sólo guarda orígenes menores que j = origen(clave):
    // con el testigo descendente, A[i] > clave en todo el ciclo interno.
    assert.equal(worst.outcome, "exact");
    assert.equal(worst.notation, "O(n^2)");
});

test("las regiones de orígenes sobreviven a escrituras que respetan sus cotas", () => {
    const isMeasure = name => name === "Longitud(A)";
    const region = (from, to, low, high) => ({
        kind: "region",
        array: "A",
        from: toAffine(expression(from)),
        to: toAffine(expression(to)),
        low: toAffine(expression(low)),
        high: toAffine(expression(high))
    });
    const prefix = region("0", "j - 1", "0", "j - 1");
    const context = FactContext.fromFacts(
        [
            prefix,
            { ...FactContext.empty().withIdentity(["A"]).regions[0], from: toAffine(expression("j")) },
            { kind: "inequality", affine: toAffine(expression("j - 1")), strict: false },
            { kind: "inequality", affine: toAffine(expression("Longitud(A) - 1 - j")), strict: false }
        ],
        isMeasure
    );

    // El prefijo y la celda j (identidad) cubren [0, j] con orígenes ≤ j.
    assert.equal(context.entails(region("0", "j", "0", "j")), true);
    assert.equal(context.entails(region("0", "j", "0", "j - 1")), false);
    // [j + 1, Longitud(A) - 1] puede ser vacío; si no lo es, la identidad lo cubre.
    assert.equal(
        context.entails({
            ...context.regions[1],
            from: toAffine(expression("j + 1"))
        }),
        true
    );

    const clave = context.assign(expression("clave"), expression("A[j]"));

    assert.deepEqual(
        clave.originOf(expression("clave")).lows,
        [toAffine(expression("j"))]
    );

    // Escribir un valor de origen j dentro del prefijo rompe su cota j - 1...
    const written = clave.assign(expression("A[0]"), expression("clave"));

    assert.equal(written.entails(prefix), false);
    // ...pero no la de [0, j] si el contexto la guarda como región (así la
    // propone el invariante de un ciclo).
    const widened = FactContext.fromFacts(
        [...clave.facts(), region("0", "j", "0", "j")],
        isMeasure
    );

    assert.equal(
        widened
            .assign(expression("A[0]"), expression("clave"))
            .entails(region("0", "j", "0", "j")),
        true
    );

    // x = x + 1 reescribe los hechos sobre x en vez de olvidarlos.
    const moved = FactContext.empty(isMeasure)
        .assume(expression("i >= 0"))
        .assign(expression("i"), expression("i - 1"));

    assert.equal(moved.decide(">=", toAffine(expression("i + 1"))), true);
});

test("el invariante de los ciclos de inserción describe el prefijo ya ordenado", () => {
    const declaration = parse(INSERTION).statements[0];
    const facts = analyzeFunctionInputs(declaration);
    const environment = createFactEnvironment({
        parameterArrays: facts.arrayParameters,
        readOnlyCalls: new Set(["Longitud"]),
        measures: facts.measures
    });
    const outer = declaration.body.statements[0];
    const head = environment.loopHead(
        outer,
        environment.empty()
            .withIdentity(facts.orderedArrays)
            .assign(outer.initializer.left, outer.initializer.right)
    );
    const keys = head.facts().map(factKey);

    // ∀x ∈ [0, j - 1]: origen(A[x]) ∈ [0, j - 1] y la identidad desde j.
    assert.ok(keys.includes("r:A:0:1*j+-1:0:1*j+-1"), keys.join("\n"));
    assert.ok(keys.includes("r:A:1*j+0:1*Longitud(A)+-1:1*@+0:1*@+0"), keys.join("\n"));
});

test("los testigos ordenados no afirman de más cuando el arreglo se reescribe", () => {
    // Comparar con A[j], que el desplazamiento sobrescribe: el ciclo interno
    // hace a lo más una vuelta, así que el peor caso real es Θ(n).
    assert.notEqual(
        scenario([
            "F(A[])",
            "    para j = 1 hasta Longitud(A) - 1",
            "        clave = A[j]",
            "        i = j - 1",
            "        mientras i >= 0 y A[i] > A[j]",
            "            A[i + 1] = A[i]",
            "            i = i - 1",
            "        A[i + 1] = clave",
            "    retornar A"
        ], "worst").outcome,
        "exact"
    );

    // Un valor de fuera del prefijo entra en él: el ciclo interno se detiene
    // pronto con el testigo descendente.
    assert.notEqual(
        scenario([
            "F(A[])",
            "    n = Longitud(A)",
            "    para j = 1 hasta n - 1",
            "        A[j - 1] = A[n - 1]",
            "        i = j - 1",
            "        mientras i >= 0 y A[i] > A[j]",
            "            i = i - 1",
            "    retornar A"
        ], "worst").outcome,
        "exact"
    );

    // Sin la inserción final el prefijo conserva sus orígenes: el peor caso
    // sigue siendo Θ(n²).
    assert.deepEqual(
        scenario(INSERTION.filter(line => !line.includes("A[i + 1] = clave")), "worst"),
        { outcome: "exact", notation: "O(n^2)" }
    );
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

    // La tabla no es una entrada libre: para cada n los primos obligan
    // a ejecutar el marcado tanto en el mejor caso como en el peor.
    assert.equal(best.outcome, "exact");
    assert.equal(best.notation, "O(n log log n)");
});

test("la bandera de una pasada sin intercambios da el mejor caso de burbuja", () => {
    const best = scenario([
        "BURBUJA(A[])",
        "    n = Longitud(A)",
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
        "    para k = 1 hasta Longitud(A)",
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
    assert.equal(await growth(INSERTION, descending, "n^2"), "consistent");
});

function expression(text) {
    const { ast } = parseSource(`F(A[])\n    x = ${text}`);

    return ast.statements[0].body.statements[0].right;
}

function parse(lines) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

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
