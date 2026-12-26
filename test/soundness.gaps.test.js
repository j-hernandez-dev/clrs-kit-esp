import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "./support/ComplexityCoverage.js";
import { arrayEffects } from "../src/complex/function-semantics/SizeEffects.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { SymbolicValueResolver } from "../src/complex/iteration/SymbolicValueResolver.js";
import {
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";
import { analyzeFunctionInputs } from "../src/complex/scenario/FunctionInputs.js";

const PARTITION = [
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
const QUICKSORT = [
    "QUICKSORT(A[], p, r)",
    "    si p < r",
    "        q = PARTICION(A, p, r)",
    "        QUICKSORT(A, p, q - 1)",
    "        QUICKSORT(A, q + 1, r)"
];

test("un ciclo acotado por Longitud(A) que puede alargar A no tiene conteo", async () => {
    const appending = [
        "CRECE(A[])",
        "    i = 0",
        "    mientras i < Longitud(A)",
        "        A[Longitud(A)] = 0",
        "        i = i + 1",
        "    retornar i"
    ];

    // El runtime agranda el arreglo al escribir en A[Longitud(A)]: el ciclo no
    // termina. Antes se afirmaba Θ(n).
    const compiled = await compileMeasuredFunction(appending, "CRECE");
    const runs = await measureSteps(compiled, {
        sizes: [4, 8],
        input: size => [Array.from({ length: size }, () => 0)]
    });

    assert.ok(runs.every(run => run.status === "exhausted"));

    for (const lines of [
        appending,
        // `para` vuelve a evaluar su límite: A[i + 1] alarga A en la última
        // vuelta.
        [
            "CRECE(A[])",
            "    para i = 0 hasta Longitud(A) - 1",
            "        A[i + 1] = 0",
            "    retornar 0"
        ],
        // Lo mismo a través de otra función.
        [
            "Agregar(A[])",
            "    A[Longitud(A)] = 0",
            "CRECE(A[])",
            "    i = 0",
            "    mientras i < Longitud(A)",
            "        Agregar(A)",
            "        i = i + 1",
            "    retornar i"
        ],
        [
            "PON(A[], k)",
            "    A[k] = 0",
            "CRECE(A[])",
            "    para i = 0 hasta Longitud(A) - 1",
            "        PON(A, i + 1)",
            "    retornar 0"
        ]
    ]) {
        assert.equal(scenario(lines, "CRECE", "worst").notation, "O(?)", lines.join(" / "));
    }
});

test("las escrituras demostradas dentro del arreglo conservan el conteo", () => {
    // PON(A, k) exige k < Longitud(A); i < Longitud(A) lo cumple.
    assert.deepEqual(
        scenario([
            "PON(A[], k)",
            "    A[k] = 0",
            "LLENA(A[])",
            "    para i = 0 hasta Longitud(A) - 1",
            "        PON(A, i)",
            "    retornar 0"
        ], "LLENA", "worst"),
        { outcome: "exact", notation: "O(n)" }
    );
    // A[i + 1] dentro de `mientras i >= 0 …` con i ≤ j - 1 y j < Longitud(A).
    assert.deepEqual(
        scenario([
            "INSERCION(A[])",
            "    para j = 1 hasta Longitud(A) - 1",
            "        clave = A[j]",
            "        i = j - 1",
            "        mientras i >= 0 y A[i] > clave",
            "            A[i + 1] = A[i]",
            "            i = i - 1",
            "        A[i + 1] = clave",
            "    retornar A"
        ], "INSERCION", "worst"),
        { outcome: "exact", notation: "O(n^2)" }
    );
});

test("los efectos de una función sobre la longitud de sus arreglos tienen obligaciones", () => {
    const effects = arrayEffects(parse([...PARTITION, ...QUICKSORT]));
    const describe = affine =>
        Object.entries(affine.coefficients)
            .map(([name, value]) => `${value === 1 ? "" : value}${name}`)
            .join("+") + (affine.constant === 0 ? "" : `${affine.constant}`);
    const partition = effects.get("PARTICION");
    const quicksort = effects.get("QUICKSORT");

    // Con p > r, PARTICION escribe en A[p]: sin precondición puede alargar A.
    assert.equal(partition.arrays.get("A").grows, true);
    // Con p ≤ r sus escrituras quedan en [p, r]: basta r < Longitud(A).
    assert.deepEqual(
        partition.variants.map(variant => [
            describe(variant.requires[0].affine),
            variant.arrays.get("A").grows,
            variant.arrays.get("A").bounds.map(describe).sort()
        ]),
        [["r+-1p", false, ["r", "r-1"]]]
    );
    // QUICKSORT llama a PARTICION con p < r y se llama con subintervalos:
    // exige lo mismo de quien lo llama.
    assert.equal(quicksort.arrays.get("A").grows, false);
    assert.deepEqual(quicksort.arrays.get("A").bounds.map(describe).sort(), ["r", "r-1"]);
});

test("un parámetro que no acota nada es un valor, no una medida", () => {
    const lines = [
        "G(n, m, x)",
        "    si x > 0",
        "        para i = 1 hasta n",
        "            escribir i",
        "    sino",
        "        para j = 1 hasta m",
        "            escribir j"
    ];
    const facts = analyzeFunctionInputs(parse(lines).statements[0]);

    assert.deepEqual([...facts.sizeParameters].sort(), ["m", "n"]);
    assert.deepEqual([...facts.valueParameters], ["x"]);

    // El parámetro x puede elegir cualquiera de los dos recorridos. Para
    // el peor caso basta el máximo de la familia de entradas testigo.
    assert.deepEqual(scenario(lines, "G", "best"), {
        outcome: "exact", notation: "O(min(n, m))"
    });
    assert.deepEqual(scenario(lines, "G", "worst"), {
        outcome: "exact", notation: "O(n + m)"
    });

    // Si la guarda la deciden los tamaños, no hay un testigo libre para
    // alcanzar la rama más costosa: aquí siempre se recorre el menor.
    const fixed = lines.map(line => line.replace(", x)", ")").replace("x > 0", "n < m"));
    const worst = scenario(fixed, "G", "worst");
    assert.ok(worst.outcome !== "exact" || worst.notation === "O(min(n, m))");
});

// Hallazgos de las pruebas diferenciales con programas aleatorios.

test("un ciclo que un testigo no recorre no cuesta su trayectoria completa", async () => {
    // El cuerpo depende de i: la agregación lo sumaba a lo largo de toda la
    // trayectoria aunque el testigo (x = A[0]) no diera ninguna vuelta, y el
    // mejor caso salía Θ(n²). Es Θ(1).
    const lines = [
        "F(A[], x)",
        "    c = 0",
        "    i = 0",
        "    mientras i < Longitud(A) y A[i] != x",
        "        para j = i bajahasta 1",
        "            c = c + 1",
        "        i = i + 1",
        "    retornar c"
    ];
    const compiled = await compileMeasuredFunction(lines, "F");
    const runs = await measureSteps(compiled, {
        sizes: [16, 256],
        input: size => [Array.from({ length: size }, () => 3), 3]
    });

    assert.equal(runs[0].steps, runs[1].steps);
    assert.deepEqual(scenario(lines, "F", "best"), { outcome: "exact", notation: "O(1)" });
    assert.deepEqual(scenario(lines, "F", "worst"), { outcome: "exact", notation: "O(n^2)" });
});

test("una función con varios ciclos y condicionales se analiza sin abortar", () => {
    // El flujo de datos tenía un presupuesto fijo de pasos: con 42 bloques
    // y ~32 visitas por bloque antes de ensanchar, lanzaba un error.
    const lines = [
        "F(A[], x)",
        "    c = 0",
        "    para i = Piso(Longitud(A) / 2) bajahasta 0",
        "        j = Longitud(A)",
        "        mientras j > 1",
        "            c = c + 1",
        "            si A[i] > x",
        "                c = c + 1",
        "            j = Piso(j / 2)",
        "        k = Longitud(A)",
        "        mientras k > 1",
        "            si A[i] > x",
        "                c = c + 1",
        "            c = c + 1",
        "            k = Piso(k / 2)",
        "    h = Longitud(A)",
        "    mientras h > 1",
        "        si A[0] > x",
        "            c = c + 1",
        "        si A[0] > x",
        "            c = c + 1",
        "        h = Piso(h / 2)",
        "    retornar c"
    ];

    assert.deepEqual(scenario(lines, "F", "worst"), { outcome: "exact", notation: "O(n log n)" });
});

test("un índice acotado por Piso(Longitud(A) / 2) queda dentro del arreglo", () => {
    // `i ≤ Piso(e)` implica `i ≤ e`: sin esa cota, las escrituras A[j] con
    // j ≤ i se suponían capaces de alargar A.
    assert.deepEqual(
        scenario([
            "F(A[], x)",
            "    c = 0",
            "    para i = 0 hasta Piso(Longitud(A) / 2)",
            "        para j = 0 hasta i",
            "            si A[j] > A[0]",
            "                t = A[j]",
            "                A[j] = A[0]",
            "                A[0] = t",
            "            c = c + 1",
            "    retornar c"
        ], "F", "worst"),
        { outcome: "exact", notation: "O(n^2)" }
    );
});

// Hallazgos del punto 3 (generador con `sino` y variables elegidas en
// ramas).

test("suponer falsa una comparación es suponer su negación", () => {
    const identifier = name => ({ type: "Identifier", name });
    const comparison = operator => ({
        type: "BinaryExpression",
        operator,
        left: identifier("a"),
        right: identifier("b")
    });
    const negated = operator => {
        const resolver = new SymbolicValueResolver();

        resolver.define("a");
        resolver.define("b");
        resolver.assume(comparison(operator), false);

        return resolver.getConstraints().map(constraint => constraint.operator);
    };

    // Antes se intercambiaban los operandos: `a < b` falso daba `a > b` y
    // `m == 2` falso daba `m == 2`.
    assert.deepEqual(
        ["<", "<=", ">", ">=", "==", "!="].map(negated),
        [[">="], [">"], ["<="], ["<"], ["!="], ["=="]]
    );
});

test("la rama falsa de una igualdad no hace inalcanzable lo que sigue", async () => {
    // La negación de `m == 2` era `m == 2`: con m ∈ {0, 1}, la rama falsa
    // del segundo `si` era imposible, el ciclo no daba otra vuelta y el
    // `para` interno desaparecía. Se afirmaba O(n); es Θ(n²).
    const lines = [
        "F(A[], x)",
        "    c = 0",
        "    k = 0",
        "    mientras k < Longitud(A)",
        "        m = 0",
        "        si A[k] > x",
        "            m = 1",
        "        sino",
        "            m = 2",
        "        si m == 2",
        "            para h = 0 hasta k - 1",
        "                c = c + 1",
        "        m = 0",
        "        si A[k] > x",
        "            m = 1",
        "        si m == 2",
        "            c = c + 1",
        "        k = k + 1",
        "    retornar c"
    ];
    const compiled = await compileMeasuredFunction(lines, "F");
    const [small, large] = await measureSteps(compiled, {
        sizes: [32, 128],
        input: size => [Array.from({ length: size }, () => 0), 1]
    });

    assert.ok(large.steps > small.steps * 10, `${small.steps} → ${large.steps}`);
    assert.deepEqual(scenario(lines, "F", "worst"), { outcome: "exact", notation: "O(n^2)" });
});

test("una variable con valores distintos en las ramas no hereda restricciones viejas", () => {
    const identifier = name => ({ type: "Identifier", name });
    const equals = value => ({
        type: "BinaryExpression",
        operator: "==",
        left: identifier("m"),
        right: { type: "NumberLiteral", value }
    });
    const before = new SymbolicValueResolver();

    before.define("m");
    before.assume(equals(2), true);

    const one = before.clone();
    const two = before.clone();

    one.assign("m", { type: "NumberLiteral", value: 1 });
    two.assign("m", { type: "NumberLiteral", value: 0 });
    before.merge([one, two], 1);

    // `m == 2` hablaba del valor anterior de m; el nuevo vale 0 o 1 y es otro
    // símbolo, así que ninguna restricción lo menciona.
    const value = before.get("m").name;

    assert.notEqual(value, "m");
    assert.ok(before.getConstraints().every(constraint =>
        constraint.left.name !== value && constraint.right.name !== value
    ));
    assert.equal(before.evaluateCondition(equals(1)), null);
});

test("los hechos después de un si-sino incluyen la rama sino", () => {
    // Con x ≤ 0, m = 5 y el ciclo no corre: el mejor caso es Θ(1). Antes la
    // unión de hechos omitía el `sino` y suponía m = 0.
    assert.deepEqual(
        scenario([
            "F(A[], x)",
            "    m = 0",
            "    si x > 0",
            "        m = 0",
            "    sino",
            "        m = 5",
            "    c = 0",
            "    si m == 0",
            "        para i = 0 hasta Longitud(A) - 1",
            "            c = c + 1",
            "    retornar c"
        ], "F", "best"),
        { outcome: "exact", notation: "O(1)" }
    );
});

test("un testigo que decide un si conserva los hechos de su rama", () => {
    // Con A[0] ≤ x el testigo no entra al primer `si`: m sigue en 0 y el
    // ciclo no corre. Antes los hechos compartidos (m ∈ {0, 1}) no decidían
    // `m == 1`: mejor caso O(n) como cota superior.
    const lines = [
        "F(A[], x)",
        "    m = 0",
        "    si A[0] > x",
        "        m = 1",
        "    c = 0",
        "    si m == 1",
        "        para i = 0 hasta Longitud(A) - 1",
        "            c = c + 1",
        "    retornar c"
    ];

    assert.deepEqual(scenario(lines, "F", "best"), { outcome: "exact", notation: "O(1)" });
    assert.deepEqual(scenario(lines, "F", "worst"), { outcome: "exact", notation: "O(n)" });
});

// Composición entre funciones: quien llama hereda la certeza del llamado.

const IMPOSSIBLE_BRANCH = [
    "G(A[])",
    "    c = 0",
    "    si A[0] > A[1] y A[1] > A[0]",
    "        para i = 0 hasta Longitud(A) - 1",
    "            c = c + 1",
    "    retornar c"
];

test("quien llama no afirma exacto el peor caso que el llamado sólo acota", async () => {
    // La rama de G nunca corre: su peor caso es O(n) como cota superior y
    // cuesta Θ(1). Antes USA, que sólo llama a G, afirmaba Θ(n).
    const lines = [...IMPOSSIBLE_BRANCH, "USA(A[])", "    retornar G(A)"];
    const compiled = await compileMeasuredFunction(lines, "USA");
    const runs = await measureSteps(compiled, {
        sizes: [16, 1024],
        input: size => [Array.from({ length: size }, (_, index) => index)]
    });

    assert.equal(runs[0].steps, runs[1].steps);
    assert.deepEqual(scenario(lines, "G", "worst"), { outcome: "upper-bound", notation: "O(n)" });
    assert.deepEqual(scenario(lines, "USA", "worst"), { outcome: "upper-bound", notation: "O(n)" });

    // Lo mismo con el hundimiento iterativo, cuyo peor caso no tiene testigo.
    assert.deepEqual(
        scenario([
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
            "    retornar i",
            "RaizCuadrada(A[])",
            "    HUNDIR(A, Longitud(A))"
        ], "RaizCuadrada", "worst"),
        { outcome: "upper-bound", notation: "O(log n)" }
    );
});

test("una llamada incierta que no determina el orden no quita la exactitud", () => {
    // El ciclo propio cuesta Θ(n²); G aporta a lo sumo O(n).
    assert.deepEqual(
        scenario([
            ...IMPOSSIBLE_BRANCH,
            "USA(A[])",
            "    c = 0",
            "    para i = 0 hasta Longitud(A) - 1",
            "        para j = 0 hasta Longitud(A) - 1",
            "            c = c + 1",
            "    retornar c + G(A)"
        ], "USA", "worst"),
        { outcome: "exact", notation: "O(n^2)" }
    );
    // Y una llamada exacta se compone como antes.
    assert.deepEqual(
        scenario([
            "BUSCA(A[], x)",
            "    para i = 0 hasta Longitud(A) - 1",
            "        si A[i] == x",
            "            retornar i",
            "    retornar -1",
            "USA(A[])",
            "    retornar BUSCA(A, 7)"
        ], "USA", "worst"),
        { outcome: "exact", notation: "O(n)" }
    );
});

function scenario(lines, name, which) {
    const summary = summarizeComplexityCoverage({
        report: analyze(lines),
        functionName: name,
        scenario: which
    });
    const details = summary.functions.find(item => item.name === name).scenarios[which];

    return { outcome: details.outcome, notation: details.notation };
}

function parse(lines) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    return ast;
}

function analyze(lines) {
    return new CostAnalysisVisitor().costAnalysis(parse(lines));
}
