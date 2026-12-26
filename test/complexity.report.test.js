import test from "node:test";
import assert from "node:assert/strict";

import {
    CompilationService
} from "../src/compiler/services/CompilationService.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import {
    ComplexityReportBuilder
} from "../src/complex/report/ComplexityReportBuilder.js";
import {
    ComplexityResultKind,
    presentComplexityResult
} from "../src/complex/report/ComplexityResultPresentation.js";
import {
    complexityReferenceCatalog
} from "./fixtures/complexity-reference-catalog.js";
import { complexityVariantsCatalog } from "./fixtures/complexity-variants-catalog.js";
import { withLibraries } from "./support/LibraryPrograms.js";
import { createVisualizationMessage, WebviewDirection, WebviewMode } from "../src/api/shared/webview.js";
import { traceCallsLabel, traceNotes } from "../frontend/src/report/ReportLabels.js";

test("construye un informe serializable con escenarios, pasos y navegación", () => {
    const costReport =
        new CompilationService()
            .analyzeSource([
                "LINEAL(n)",
                "    si n > 1",
                "        retornar LINEAL(n - 1)",
                "    retornar 0",
                "USA(n)",
                "    LINEAL(n)"
            ].join("\n"));
    const report =
        new ComplexityReportBuilder()
            .build(costReport, {
                uri: "file:///algoritmo.clrs",
                fileName: "algoritmo.clrs",
                version: 7
            });
    const linear = report.functions[0];
    const consumer = report.functions[1];

    assert.equal(
        report.document.version,
        7
    );
    assert.equal(linear.name, "LINEAL");
    assert.equal(
        linear.best.asymptotic.notation,
        "O(n)"
    );
    assert.equal(
        linear.worst.asymptotic.notation,
        "O(n)"
    );
    // El mejor caso es Θ(n) por una recursión forzada a escala y el peor
    // caso es O(n): el peor caso queda encerrado en Θ(n).
    assert.equal(
        linear.worst.conclusion.notation,
        "Θ(n)"
    );
    assert.equal(
        linear.worst.conclusion.kind,
        "tight"
    );
    assert.equal(
        linear.worst.conclusion
            .proof.verified,
        true
    );
    assert.equal(
        linear.best.explanations.length,
        3
    );
    assert.match(
        linear.worst.simplified.latex,
        /TLINEAL/
    );
    assert.equal(
        consumer.callGraph.edges[0].to,
        "TLINEAL"
    );
    assert.equal(
        JSON.parse(
            JSON.stringify(report)
        ).functions.length,
        2
    );
});

test("distingue informes conocidos, parciales y desconocidos", () => {
    const service =
        new CompilationService();
    const partial =
        new ComplexityReportBuilder()
            .build(
                service.analyzeSource([
                    "H(n)",
                    "    retornar n > 0",
                    "G(n)",
                    "    si n > 0",
                    "        escribir 1",
                    "    sino",
                    "        mientras H(n)",
                    "            escribir n"
                ].join("\n"))
            );
    const functionReport =
        partial.functions.find(
            item => item.name === "G"
        );

    assert.equal(partial.status, "partial");
    assert.equal(
        functionReport.status,
        "partial"
    );
    assert.equal(
        functionReport.best.status,
        "known"
    );
    assert.equal(
        functionReport.worst.status,
        "unknown"
    );
    assert.equal(
        functionReport.worst
            .conclusion.notation,
        "No determinado"
    );
    assert.ok(
        functionReport.worst
            .reasons.length > 0
    );
});

test("aísla órdenes y proveniencia entre análisis con las mismas funciones", () => {
    const analyzer = new CostAnalysisVisitor();
    const service = new CompilationService({ costAnalyzerFactory: () => analyzer });
    const builder = new ComplexityReportBuilder();
    const analyze = start => service.analyzeSource([
        "incluir \"clrs.lib.std\"",
        "RECORRE(n, A)",
        `    para i = ${start} hasta n - 1`,
        "        escribir i",
        "USA(A)",
        "    RECORRE(Longitud(A), A)"
    ].join("\n"));

    const known = analyze("0");
    const unknown = analyze("A[0]");
    const trace = report => report.interproceduralProvenance.traceFor("USA", "worst")[0].children[0];
    const caller = report => builder.build(report).functions.find(fn => fn.name === "USA");

    assert.equal(trace(known).callee, "TRECORRE");
    assert.equal(trace(known).notation, "O(n)");
    assert.equal(trace(unknown).callee, "TRECORRE");
    assert.equal(trace(unknown).notation, "O(?)");
    assert.equal(trace(unknown).code, "CLRS_ASYMPTOTIC_UNKNOWN_COST");
    assert.equal(caller(known).worst.asymptotic.notation, "O(n)");
    assert.equal(caller(unknown).status, "unknown");
    assert.ok(caller(unknown).worst.reasons.some(reason => reason.code === trace(unknown).code));
});

test("expone el método y la seguridad de recurrencias avanzadas", () => {
    const service =
        new CompilationService();
    const mixed =
        new ComplexityReportBuilder()
            .build(
                service.analyzeSource([
                    "MIXTA(n)",
                    "    si n > 1",
                    "        MIXTA(n - 1)",
                    "        MIXTA(n / 2)"
                ].join("\n"))
            ).functions[0].worst;
    const quasiPolynomial =
        new ComplexityReportBuilder()
            .build(
                service.analyzeSource([
                    "CUASI(n)",
                    "    si n > 1",
                    "        para i = 1 hasta n",
                    "            CUASI(n / 2)",
                    "    retornar 0"
                ].join("\n"))
            ).functions[0].worst;

    assert.equal(
        mixed.confidence,
        "upper-bound"
    );
    assert.equal(
        mixed.recurrence.method,
        "mixed-reduction-upper-bound"
    );
    assert.equal(
        mixed.recurrence.tight,
        false
    );
    assert.equal(
        mixed.conclusion.kind,
        "upper-bound"
    );
    assert.equal(
        mixed.conclusion.notation,
        "O(2^n)"
    );
    assert.equal(
        quasiPolynomial
            .recurrence.method,
        "quasi-polynomial-product"
    );
    assert.match(
        quasiPolynomial
            .conclusion.latex,
        /\\log_\{2\}/
    );
    // CUASI sólo puede seguir su camino recursivo para entradas grandes: el
    // mejor caso es el mismo producto y encierra al peor caso.
    assert.match(
        quasiPolynomial
            .conclusion.latex,
        /^\\Theta/
    );
});

test("presenta cada alcance asintótico sin fortalecer la conclusión", () => {
    const determined = {
        status: "determined",
        notation: "O(n)"
    };
    const tight =
        presentComplexityResult({
            analysis: determined,
            confidence: "exact"
        });
    const lower =
        presentComplexityResult({
            analysis: determined,
            confidence: "lower-bound"
        });
    const conditional =
        presentComplexityResult({
            analysis: {
                status: "conditional",
                notation: "O(n)"
            },
            confidence: "upper-bound"
        });
    const unknown =
        presentComplexityResult({
            analysis: {
                status: "unknown",
                notation: "O(?)"
            },
            confidence: "exact"
        });
    const unsupportedProof =
        presentComplexityResult({
            analysis: {
                status: "determined",
                notation: "O(n)",
                boundKind: "unknown"
            },
            confidence: "exact"
        });

    assert.equal(tight.notation, "Θ(n)");
    assert.equal(
        tight.sourceNotation,
        "O(n)"
    );
    assert.equal(lower.notation, "Ω(n)");
    assert.equal(
        conditional.kind,
        ComplexityResultKind
            .UPPER_BOUND
    );
    assert.equal(
        conditional.conditional,
        true
    );
    assert.equal(
        unknown.notation,
        "No determinado"
    );
    assert.equal(
        unknown.kind,
        ComplexityResultKind.UNKNOWN
    );
    assert.equal(tight.verified, true);
    assert.equal(
        tight.proofStatus,
        "verified"
    );
    assert.equal(
        unsupportedProof.kind,
        ComplexityResultKind.UNQUALIFIED
    );
    assert.equal(
        unsupportedProof.notation,
        "O(n)"
    );
    assert.equal(
        unsupportedProof.verified,
        false
    );
});

test("cada escenario expone la mejor cota disponible, su testigo y su regla", () => {
    const scenarios = id => {
        const entry = complexityReferenceCatalog.find(item => item.id === id);
        const report = new CompilationService().analyzeSource(withLibraries(entry.source));
        const built = new ComplexityReportBuilder().build(report);

        return built.functions.find(item => item.name === entry.functionName);
    };

    // Quicksort no tiene Θ: el mejor caso queda entre su Ω y el O del peor.
    const quicksort = scenarios("quicksort");

    assert.equal(quicksort.best.conclusion.notation, "Ω(n log n)");
    assert.equal(quicksort.best.bounds.range, "entre Ω(n log n) y O(n^2)");
    assert.equal(quicksort.best.bounds.upper.from, "worst");
    assert.equal(quicksort.worst.bounds.rule.code, "recurrence:variable-split");

    assert.match(quicksort.best.conclusion.summary, /mínimo no crece más rápido/u);
    assert.match(quicksort.worst.conclusion.summary, /Falta demostrar que se alcanza/u);
    assert.match(quicksort.worst.recurrence.methodLabel, /pivote/u);
    // El peor caso del montículo toma su piso del mejor caso.
    const heapsort = scenarios("heapsort");

    assert.equal(heapsort.worst.bounds.range, "entre Ω(n) y O(n log n)");
    assert.equal(heapsort.worst.bounds.lower.from, "best");

    // La inserción nombra la entrada que realiza cada caso.
    const insertion = scenarios("insertion-sort");

    assert.equal(insertion.best.bounds.range, null);
    assert.equal(insertion.worst.bounds.rule.code, "witness-bounds");
    assert.equal(
        insertion.worst.bounds.witness.label,
        "arreglos en orden descendente con valores distintos"
    );

    // Si el costo no depende de los valores, no hay testigo que nombrar.
    const sum = scenarios("array-sum");

    assert.equal(sum.best.bounds.witness, null);
    assert.equal(sum.best.bounds.rule.code, "input-independent");
    assert.ok(sum.evidence.includes("Medidas: n = Longitud(A)."));
    assert.doesNotMatch(sum.best.conclusion.summary, /testigo/u);
    assert.match(insertion.worst.conclusion.summary, /testigo alcanza ese orden/u);
    assert.doesNotMatch(JSON.stringify(insertion), /al menos O\(/u);
    assert.match(JSON.stringify(insertion), /al menos Ω\(/u);

    const enumeration = scenarios("permutations");
    assert.equal(enumeration.best.conclusion.latex, "\\Theta\\left(n \\cdot \\left(n - k\\right)!\\right)");
    assert.match(enumeration.worst.recurrence.methodLabel, /árbol de búsqueda/u);

    // Las recurrencias nombran su método.
    assert.equal(scenarios("merge-sort").best.bounds.rule.label, "teorema maestro");
    assert.equal(
        scenarios("recursive-fibonacci").best.bounds.rule.label,
        "raíz característica de una recurrencia lineal"
    );

    // Todo se serializa para el Webview.
    assert.deepEqual(
        JSON.parse(JSON.stringify(quicksort.best.bounds)),
        quicksort.best.bounds
    );
});

/** Funciones que recorren `n` y llaman a otras: `calls(i)` son las que llama la número `i`. */
function callingFunctions(count, calls) {
    return Array.from({ length: count }, (_, index) => [
        `F${index}(n)`,
        "    s = 0",
        "    para i = 1 hasta n",
        "        s = s + i",
        ...calls(index).map(callee => `    s = s + F${callee}(n)`),
        "    retornar s"
    ].join("\n")).join("\n\n");
}

function buildReport(source) {
    return new ComplexityReportBuilder().build(
        new CompilationService().analyzeSource(withLibraries(source)), { version: 1 }
    );
}

function referenceReport(id) {
    const { source, functionName } = complexityReferenceCatalog.find(entry => entry.id === id);

    return buildReport(source).functions.find(({ name }) => name === functionName);
}

test("la traza enseña cada llamada una vez, aunque el análisis la evalúe varias", () => {
    const { interprocedural } = referenceReport("quicksort").worst;
    const [root] = interprocedural.traces;

    assert.deepEqual(root.children.map(step => [step.caller, step.functionName, step.result.notation]), [
        ["QUICKSORT", "PARTICION", "O(n)"]
    ]);
    assert.equal(traceCallsLabel(interprocedural), "1 llamada");
    // La propia función no es una llamada: no recibe argumentos.
    assert.equal(root.caller, null);
    assert.deepEqual([root.bindings, root.replacements], [[], []]);
    assert.deepEqual(root.children[0].bindings.map(({ parameter }) => parameter), ["A", "p", "r"]);

    // Dos llamadas distintas a la misma función sí son dos pasos.
    const twice = buildReport("G(n)\n    para i = 1 hasta n\n        escribir i\n\nF(a, b)\n    G(a)\n    G(b * b)");

    assert.deepEqual(
        twice.functions[1].worst.interprocedural.traces[0].children
            .map(({ bindings }) => bindings[0].argument.text).sort(),
        ["a", "b^2"]
    );
    assert.equal(traceCallsLabel(twice.functions[1].worst.interprocedural), "2 llamadas");
});

test("el informe de un programa con muchas funciones cabe en la vista y dice qué no enseña", () => {
    const steps = function* (step) {
        yield step;

        for (const child of step.children) {
            yield* steps(child);
        }
    };
    const traceOf = item => [...steps(item.worst.interprocedural.traces[0])];
    const open = report => createVisualizationMessage(WebviewMode.REPORT, WebviewDirection.RESPONSE, {
        type: "complexity-report", report, selectedFunctionId: null, documentVersion: 1
    });

    // Una cadena de cuarenta: cada función enseña las doce siguientes.
    const chain = buildReport(callingFunctions(40, index => index < 39 ? [index + 1] : []));
    const links = traceOf(chain.functions[0]);

    assert.doesNotThrow(() => open(chain));
    assert.deepEqual(links.map(({ functionName }) => functionName), Array.from({ length: 13 }, (_, index) => `F${index}`));
    assert.deepEqual(traceNotes(links.at(-1)).map(({ text }) => text), [
        "Las llamadas que faltan están en el informe de F12."
    ]);
    assert.deepEqual(links.slice(0, -1).flatMap(traceNotes), []);

    // Seis capas de cinco funciones, cada una con todas las siguientes: hay 3905 caminos.
    const layered = buildReport(callingFunctions(30, index => index < 25
        ? Array.from({ length: 5 }, (_, next) => (Math.floor(index / 5) + 1) * 5 + next)
        : []));
    const shown = traceOf(layered.functions[0]);

    assert.doesNotThrow(() => open(layered));
    assert.ok(JSON.stringify(layered).length < 4_000_000);
    assert.equal(shown.length, 61);
    // Se empieza por las más cercanas, y cada función detalla sus llamadas una sola vez.
    assert.equal(shown.filter(({ caller }) => caller === "F0").length, 5);
    const detailed = shown.filter(({ children }) => children.length > 0).map(({ functionName }) => functionName);
    assert.equal(new Set(detailed).size, detailed.length);
    assert.ok(shown.some(({ cut }) => cut === "repeated"));
});

test("el grafo tiene todas las relaciones de una función y cuenta las llamadas repetidas", () => {
    const report = buildReport([
        "BASE(n)", "    retornar n", "",
        ...Array.from({ length: 12 }, (_, index) => `USA${index}(n)\n    retornar BASE(n) + BASE(${index})\n`)
    ].join("\n"));
    const { nodes, edges } = report.functions[0].callGraph;

    assert.equal(nodes.length, 13);
    assert.deepEqual(nodes.filter(({ current }) => current).map(({ label }) => label), ["BASE"]);
    assert.deepEqual(edges.map(({ from, to, calls }) => [from, to, calls]), Array.from(
        { length: 12 }, (_, index) => [`TUSA${index}`, "TBASE", 2]
    ));
    assert.deepEqual(
        referenceReport("merge-sort").callGraph.edges.map(({ from, to, calls }) => [from, to, calls]),
        [["TORDENA_MEZCLA", "TORDENA_MEZCLA", 2], ["TORDENA_MEZCLA", "TMEZCLA", 1]]
    );
    assert.equal(referenceReport("array-sum").callGraph, null);
});

test("una conclusión nombra la regla que la decidió, y sin conclusión no hay regla", () => {
    for (const { id, source } of [...complexityReferenceCatalog, ...complexityVariantsCatalog]) {
        for (const { name, best, worst } of buildReport(source).functions) {
            for (const { conclusion, bounds, reasons, name: scenario } of [best, worst]) {
                const where = `${id}: ${name}, ${scenario}`;

                assert.equal(bounds.rule == null, conclusion.kind === "unknown", where);
                assert.equal(reasons.length > 0, conclusion.kind === "unknown", where);
                // Un código sin nombre se mostraría tal cual.
                assert.doesNotMatch(bounds.rule?.label ?? "", /^[a-z:-]+$|^recurrencia \(/u, where);
            }
        }
    }

    assert.match(referenceReport("heapsort").worst.bounds.rule.label, /hereda de una función que llama/u);
});

test("si las dos cotas de un escenario coinciden, su orden es ajustado", () => {
    // El mejor caso de `R` es Θ(n) y ninguna ejecución pasa de O(n).
    const { functions } = buildReport([
        "R(A[], n, x)", "    si n <= 0", "        retornar 0", "    retornar S(A, n - 1, A[n - 1])", "",
        "S(A[], n, x)", "    si n <= 0", "        retornar 0", "    retornar R(A, n - 1, A[0])"
    ].join("\n"));

    for (const { best, worst } of functions) {
        assert.equal(best.conclusion.notation, "Θ(n)");
        assert.equal(worst.conclusion.notation, "Θ(n)");
        assert.equal(worst.bounds.range, null);
        assert.equal(worst.bounds.rule.code, "enclosure");
    }
});

test("lo que falta para un orden lleva a la línea que lo causa", () => {
    const { worst } = buildReport([
        "F(n)", "    k = NULO", "    leer k", "    mientras n > 0", "        n = n - k"
    ].join("\n")).functions[0];

    // Primero la causa concreta y después el costo desconocido que propaga.
    assert.deepEqual(worst.reasons.map(({ code, location }) => [code, location.startLine]), [
        ["CLRS_ITERATION_UPDATE_NOT_FOUND", 4], ["CLRS_ASYMPTOTIC_UNKNOWN_COST", 1]
    ]);
});

test("la función de costo explica los nombres que no están en el programa", () => {
    const [step] = referenceReport("merge").worst.explanations;

    assert.match(step.formula.text, /⟨i⟩ \+ ⟨j⟩/u);
    assert.match(step.explanation, /⟨i⟩ es el valor de i al salir del ciclo de la línea \d+: entre 0 y 1 \+ q - p\./u);
    assert.doesNotMatch(referenceReport("array-sum").worst.explanations[0].explanation, /⟨/u);
});
