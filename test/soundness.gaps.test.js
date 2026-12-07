import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import { arrayEffects } from "../src/complex/function-semantics/SizeEffects.js";
import { analyzeFunctionInputs } from "../src/complex/scenario/InputWitness.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import {
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";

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

test("un ciclo acotado por LONG(A) que puede alargar A no tiene conteo", async () => {
    const appending = [
        "CRECE(A[])",
        "    i = 0",
        "    mientras i < LONG(A)",
        "        A[LONG(A)] = 0",
        "        i = i + 1",
        "    retornar i"
    ];

    // El runtime agranda el arreglo al escribir en A[LONG(A)]: el ciclo no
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
            "    para i = 0 hasta LONG(A) - 1",
            "        A[i + 1] = 0",
            "    retornar 0"
        ],
        // Lo mismo a través de otra función.
        [
            "AGREGA(A[])",
            "    A[LONG(A)] = 0",
            "CRECE(A[])",
            "    i = 0",
            "    mientras i < LONG(A)",
            "        AGREGA(A)",
            "        i = i + 1",
            "    retornar i"
        ],
        [
            "PON(A[], k)",
            "    A[k] = 0",
            "CRECE(A[])",
            "    para i = 0 hasta LONG(A) - 1",
            "        PON(A, i + 1)",
            "    retornar 0"
        ]
    ]) {
        assert.equal(scenario(lines, "CRECE", "worst").notation, "O(?)", lines.join(" / "));
    }
});

test("las escrituras demostradas dentro del arreglo conservan el conteo", () => {
    // PON(A, k) exige k < LONG(A); i < LONG(A) lo cumple.
    assert.deepEqual(
        scenario([
            "PON(A[], k)",
            "    A[k] = 0",
            "LLENA(A[])",
            "    para i = 0 hasta LONG(A) - 1",
            "        PON(A, i)",
            "    retornar 0"
        ], "LLENA", "worst"),
        { outcome: "exact", notation: "O(n)" }
    );
    // A[i + 1] dentro de `mientras i >= 0 …` con i ≤ j - 1 y j < LONG(A).
    assert.deepEqual(
        scenario([
            "INSERCION(A[])",
            "    para j = 1 hasta LONG(A) - 1",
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
    // Con p ≤ r sus escrituras quedan en [p, r]: basta r < LONG(A).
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

    // Antes x se suponía grande (x > 0 siempre) y el mejor caso era Θ(n) sin
    // condiciones. Con x ≤ 0 se recorre m: el mejor caso es Θ(n) sólo si
    // m ≥ n.
    const best = scenario(lines, "G", "best");

    assert.equal(best.outcome, "conditional");
    assert.equal(best.notation, "O(n)");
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
        "    mientras i < LONG(A) y A[i] != x",
        "        para j = i bajando 1",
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
        "    para i = PISO(LONG(A) / 2) bajando 0",
        "        j = LONG(A)",
        "        mientras j > 1",
        "            c = c + 1",
        "            si A[i] > x",
        "                c = c + 1",
        "            j = PISO(j / 2)",
        "        k = LONG(A)",
        "        mientras k > 1",
        "            si A[i] > x",
        "                c = c + 1",
        "            c = c + 1",
        "            k = PISO(k / 2)",
        "    h = LONG(A)",
        "    mientras h > 1",
        "        si A[0] > x",
        "            c = c + 1",
        "        si A[0] > x",
        "            c = c + 1",
        "        h = PISO(h / 2)",
        "    retornar c"
    ];

    assert.deepEqual(scenario(lines, "F", "worst"), { outcome: "exact", notation: "O(n log n)" });
});

test("un índice acotado por PISO(LONG(A) / 2) queda dentro del arreglo", () => {
    // `i ≤ PISO(e)` implica `i ≤ e`: sin esa cota, las escrituras A[j] con
    // j ≤ i se suponían capaces de alargar A.
    assert.deepEqual(
        scenario([
            "F(A[], x)",
            "    c = 0",
            "    para i = 0 hasta PISO(LONG(A) / 2)",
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
    const { ast } = parseSource(lines.join("\n"));

    new SemanticAnalyzer().analyze(ast);

    return ast;
}

function analyze(lines) {
    return new CostAnalysisVisitor().costAnalysis(parse(lines));
}
