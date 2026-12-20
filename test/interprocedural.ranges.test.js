import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { inferReturnRange } from "../src/complex/function-semantics/ReturnRange.js";
import { lengthPreservingFunctions } from "../src/complex/function-semantics/SizeEffects.js";
import { createFactEnvironment } from "../src/complex/scenario/FactTransfer.js";
import { factKey } from "../src/complex/scenario/FactContext.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";

const PARTITION = returned => [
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
    `    retornar ${returned}`
];
const QUICKSORT = [
    "QUICKSORT(A[], p, r)",
    "    si p < r",
    "        q = PARTICION(A, p, r)",
    "        QUICKSORT(A, p, q - 1)",
    "        QUICKSORT(A, q + 1, r)"
];

test("el invariante de la partición relaciona sus dos índices", () => {
    const declaration = parse(PARTITION("i + 1")).statements[0];
    const environment = createFactEnvironment({
        parameterArrays: new Set(["A"]),
        readOnlyCalls: new Set(["Longitud"])
    });
    let context = environment.empty();

    for (const statement of declaration.body.statements.slice(0, 2)) {
        context = environment.step(statement, context);
    }

    const loop = declaration.body.statements[2];
    const head = environment.loopHead(
        loop,
        context.assign(loop.initializer.left, loop.initializer.right)
    );

    // i sólo avanza cuando j avanza: i ≤ j - 1 en cada vuelta.
    assert.ok(
        head.facts().map(factKey).includes("i:-1*i+1*j+-1>=0"),
        head.facts().map(factKey).join("\n")
    );
});

test("PARTICION devuelve un valor en [p, r] si p ≤ r", () => {
    const range = inferReturnRange(parse(PARTITION("i + 1")).statements[0]);
    const describe = affine =>
        Object.entries(affine.coefficients)
            .map(([name, value]) => `${value}${name}`)
            .join("+") + (affine.constant === 0 ? "" : `${affine.constant}`);

    assert.deepEqual(range.lower.map(describe), ["1p"]);
    // Sin la precondición no hay cota superior: con p > r el ciclo no corre
    // y la función devuelve p.
    assert.deepEqual(range.upper, []);

    const withOrder = range.variants.find(variant =>
        describe(variant.requires[0].affine) === "1r+-1p"
    );

    assert.deepEqual(withOrder.upper.map(describe), ["1r"]);
});

test("quicksort demuestra que su medida decrece con el rango de PARTICION", () => {
    const report = analyze([...PARTITION("i + 1"), ...QUICKSORT]);
    const recurrence = report.recurrenceInputAnalysis.getFunction("TQUICKSORT");

    assert.equal(recurrence.soundness.code, null);
    assert.equal(recurrence.soundness.terminationProven, true);
    assert.deepEqual(
        recurrence.calls
            .filter(call => call.recursive)
            .map(call => call.relation.kind),
        ["bounded", "bounded"]
    );

    // La partición variable no se presenta como T(n - 1), que daría una cota
    // exponencial: el peor caso es O(n²) y el mejor, Ω(n log n).
    const worst = summarizeComplexityCoverage({
        report,
        functionName: "QUICKSORT",
        scenario: "worst"
    });
    const best = summarizeComplexityCoverage({
        report,
        functionName: "QUICKSORT",
        scenario: "best"
    });

    assert.equal(worst.outcome, "upper-bound");
    assert.deepEqual(worst.notation, ["O(n^2)"]);
    assert.equal(best.outcome, "lower-bound");
    assert.deepEqual(best.notation, ["O(n log n)"]);
});

test("un rango que no garantiza progreso no demuestra la medida", () => {
    for (const lines of [
        // Puede devolver p - 1: QUICKSORT(A, q + 1, r) repetiría (p, r).
        [...PARTITION("i"), ...QUICKSORT],
        // Sin la guarda p < r la precondición p ≤ r no se demuestra.
        [
            ...PARTITION("i + 1"),
            "QUICKSORT(A[], p, r)",
            "    q = PARTICION(A, p, r)",
            "    si q > p",
            "        QUICKSORT(A, p, q - 1)"
        ],
        // El valor devuelto puede pasar de r.
        [
            "G(A[], p, r)",
            "    retornar r + 5",
            "REC(A[], p, r)",
            "    si p < r",
            "        q = G(A, p, r)",
            "        REC(A, p, q - 1)"
        ]
    ]) {
        const report = analyze(lines);
        const name = lines.filter(line => !line.startsWith(" ")).at(-1).split("(")[0];

        assert.equal(
            report.recurrenceInputAnalysis.getFunction(`T${name}`).soundness.code,
            "CLRS_RECURRENCE_MEASURE_UNPROVEN",
            name
        );
    }
});

test("las funciones que sólo escriben elementos conservan las longitudes", () => {
    assert.deepEqual(
        [...lengthPreservingFunctions(parse([...PARTITION("i + 1"), ...QUICKSORT]))].sort(),
        ["PARTICION", "QUICKSORT"]
    );
    // Leer un elemento puede extender el arreglo, y quien llama hereda el
    // efecto.
    assert.deepEqual(
        [...lengthPreservingFunctions(parse([
            "F(A[])",
            "    leer A[0]",
            "G(A[])",
            "    F(A)",
            "H(B[])",
            "    G(B)",
            "    B[0] = 1"
        ]))],
        []
    );
});

test("leer una variable descarta lo que se sabía de ella", () => {
    const report = analyze([
        "F(n)",
        "    i = 0",
        "    mientras i < n",
        "        leer i",
        "        i = i + 1",
        "    retornar i"
    ]);

    for (const scenario of ["best", "worst"]) {
        const summary = summarizeComplexityCoverage({ report, scenario });

        assert.equal(
            summary.functions[0].scenarios[scenario].notation,
            "O(?)",
            scenario
        );
    }
});

function parse(lines) {
    const { ast } = parseSource(lines.join("\n"));

    new SemanticAnalyzer().analyze(ast);

    return ast;
}

function analyze(lines) {
    return new CostAnalysisVisitor().costAnalysis(parse(lines));
}
