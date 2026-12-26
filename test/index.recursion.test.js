import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "./support/ComplexityCoverage.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import {
    compileMeasuredFunction,
    measureSteps
} from "./support/EmpiricalComplexityOracle.js";
import { withLibraries } from "./support/LibraryPrograms.js";

// Recursiones que avanzan un índice hacia un límite: lo que falta de un
// arreglo (`Longitud(A) - i`), un intervalo con los extremos en cualquier orden
// y un índice que crece geométricamente hasta una cota (hundimiento).

const SIFT_DOWN = [
    "HUNDIR(A[], i, n)",
    "    l = 2 * i + 1",
    "    r = 2 * i + 2",
    "    m = i",
    "    si l < n y A[l] > A[m]",
    "        m = l",
    "    si r < n y A[r] > A[m]",
    "        m = r",
    "    si m != i",
    "        t = A[i]",
    "        A[i] = A[m]",
    "        A[m] = t",
    "        HUNDIR(A, m, n)"
];

test("la medida de una recursión hacia el final del arreglo es Longitud(A) - i", () => {
    const lines = [
        "SUMA(A[], i)",
        "    si i >= Longitud(A)",
        "        retornar 0",
        "    retornar A[i] + SUMA(A, i + 1)"
    ];
    const definition = analyze(lines).recurrenceInputAnalysis.getFunction("TSUMA");

    assert.equal(definition.measure.kind, "length");
    assert.deepEqual(
        { ...definition.measure.affine.coefficients },
        { "Longitud(A)": 1, i: -1 }
    );
    assert.equal(definition.soundness.terminationProven, true);
    assert.deepEqual(scenarios(lines, "SUMA"), {
        best: "exact O(n)",
        worst: "exact O(n)"
    });
});

test("una búsqueda recursiva por índice tiene mejor y peor caso", () => {
    assert.deepEqual(
        scenarios([
            "BUSCAR(A[], x, i)",
            "    si i >= Longitud(A)",
            "        retornar -1",
            "    si A[i] == x",
            "        retornar i",
            "    retornar BUSCAR(A, x, i + 1)"
        ], "BUSCAR"),
        { best: "exact O(1)", worst: "exact O(n)" }
    );
});

test("el intervalo de una recursión puede tener los extremos en cualquier orden", () => {
    // `n` va antes que `i`: la medida es n - i + 1.
    assert.deepEqual(
        scenarios([
            "SUMA(A[], n, i)",
            "    si i >= n",
            "        retornar 0",
            "    retornar A[i] + SUMA(A, n, i + 1)"
        ], "SUMA"),
        { best: "exact O(n)", worst: "exact O(n)" }
    );
});

test("una comparación de datos no depende de la medida", () => {
    // `A[i] != A[j]` puede valer o no con cualquier tamaño: antes se tomaba
    // como una condición sobre la medida j - i + 1 que no se entendía.
    assert.deepEqual(
        scenarios([
            "PALINDROMO(A[], i, j)",
            "    si i >= j",
            "        retornar VERDAD",
            "    si A[i] != A[j]",
            "        retornar FALSO",
            "    retornar PALINDROMO(A, i + 1, j - 1)"
        ], "PALINDROMO"),
        { best: "exact O(1)", worst: "exact O(n)" }
    );
});

test("Longitud(A) - i no es medida si la función alarga A o cambia de arreglo", () => {
    for (const lines of [
        [
            "CRECE(A[], i)",
            "    si i >= Longitud(A)",
            "        retornar 0",
            "    A[Longitud(A)] = 0",
            "    retornar CRECE(A, i + 1)"
        ],
        [
            "CRECE(A[], B[], i)",
            "    si i >= Longitud(A)",
            "        retornar 0",
            "    retornar CRECE(B, A, i + 1)"
        ]
    ]) {
        assert.equal(
            analyze(lines).recurrenceInputAnalysis.getFunction("TCRECE").soundness.terminationProven,
            false,
            lines.join(" / ")
        );
        assert.deepEqual(scenarios(lines, "CRECE"), {
            best: "unknown O(?)",
            worst: "unknown O(?)"
        });
    }
});

test("el hundimiento recursivo duplica el índice hasta la cota", async () => {
    const definition = analyze(SIFT_DOWN).recurrenceInputAnalysis.getFunction("THUNDIR");

    // m ∈ {2i + 1, 2i + 2} con m < n en cada camino; el camino con m = i
    // no llega a la llamada (m != i).
    assert.equal(definition.measure.kind, "growth");
    assert.equal(definition.measure.index, "i");
    assert.equal(definition.measure.bound, "n");
    assert.equal(definition.measure.factor, 2);
    assert.equal(definition.soundness.terminationProven, true);
    // Con un arreglo constante ningún hijo es mayor: Θ(1). El peor caso es
    // O(log n); la cota inferior necesita un montículo testigo.
    assert.deepEqual(scenarios(SIFT_DOWN, "HUNDIR"), {
        best: "exact O(1)",
        worst: "upper-bound O(log n)"
    });

    // La raíz más pequeña baja hasta una hoja: ~log n llamadas.
    const compiled = await compileMeasuredFunction(SIFT_DOWN, "HUNDIR");
    const runs = await measureSteps(compiled, {
        sizes: [64, 4096],
        input: size => [Array.from({ length: size }, (_, index) => index), 0, size]
    });

    assert.ok(runs[1].steps < runs[0].steps * 3, `${runs[0].steps} → ${runs[1].steps}`);
});

test("un índice que se duplica con guarda Longitud(A) se analiza sin datos", () => {
    assert.deepEqual(
        scenarios([
            "DUPLICA(A[], i)",
            "    m = 2 * i + 1",
            "    si m < Longitud(A)",
            "        retornar 1 + DUPLICA(A, m)",
            "    retornar 0"
        ], "DUPLICA"),
        // Todo recorrido da los mismos pasos: no depende de los datos.
        { best: "exact O(log n)", worst: "exact O(log n)" }
    );
});

test("un índice que no crece o sin guarda no da medida de crecimiento", () => {
    for (const lines of [
        // 3 * 0 = 0: con i = 0 no avanza.
        [
            "F(A[], i, n)",
            "    si 3 * i < n",
            "        F(A, 3 * i, n)"
        ],
        // Sin guarda que acote el nuevo índice.
        [
            "F(A[], i, n)",
            "    l = 2 * i + 1",
            "    si A[i] > 0",
            "        F(A, l, n)"
        ],
        // La cota cambia en la llamada.
        [
            "F(A[], i, n)",
            "    l = 2 * i + 1",
            "    si l < n",
            "        F(A, l, n + 1)"
        ]
    ]) {
        const definition = analyze(lines).recurrenceInputAnalysis.getFunction("TF");

        assert.notEqual(definition.measure?.kind, "growth", lines.join(" / "));
        assert.equal(definition.soundness.terminationProven, false, lines.join(" / "));
    }
});

test("quien llama al hundimiento con la raíz paga log n", () => {
    // La medida (k + 1)/(0 + 1) se instancia con los argumentos.
    const result = scenarios([
        ...SIFT_DOWN,
        "EXTRAER(A[])",
        "    para k = Longitud(A) - 1 bajahasta 1",
        "        t = A[0]",
        "        A[0] = A[k]",
        "        A[k] = t",
        "        HUNDIR(A, 0, k)"
    ], "EXTRAER");

    assert.equal(result.best, "exact O(n)");
    // Hereda la cota superior del peor caso de HUNDIR.
    assert.equal(result.worst, "upper-bound O(n log n)");
});

function analyze(lines) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    return new CostAnalysisVisitor().costAnalysis(ast);
}

function scenarios(lines, name) {
    const report = analyze(lines);
    const result = {};

    for (const which of ["best", "worst"]) {
        const details = summarizeComplexityCoverage({
            report,
            functionName: name,
            scenario: which
        }).functions.find(item => item.name === name).scenarios[which];

        result[which] = `${details.outcome} ${details.notation}`;
    }

    return result;
}
