import test from "node:test";
import assert from "node:assert/strict";

import {
    CompilationService
} from "../src/compiler/services/CompilationService.js";
import {
    CostExpressionFactory as Cost
} from "../src/complex/algebra/CostExpressionFactory.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import {
    formatCostExpressionLatex
} from "../src/complex/report/CostExpressionLatexFormatter.js";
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
import { withLibraries } from "./support/LibraryPrograms.js";

test("formatea el álgebra de costos como LaTeX apto para KaTeX", () => {
    const expression = Cost.equation(
        Cost.call("TOrdenar", [
            Cost.symbol("A")
        ]),
        Cost.sum([
            Cost.product([
                Cost.symbol("n"),
                Cost.logarithm(
                    Cost.symbol("n"),
                    Cost.constant(2)
                )
            ]),
            Cost.quotient(
                Cost.symbol("m"),
                Cost.constant(2)
            )
        ])
    );

    assert.equal(
        formatCostExpressionLatex(expression),
        "TOrdenar\\left(A\\right) = n \\cdot \\log_{2}\\left(n\\right) + \\frac{m}{2}"
    );
    assert.equal(
        formatCostExpressionLatex(
            Cost.raw("costo_{x}\\ruta")
        ),
        "\\text{costo\\_\\{x\\}\\textbackslash{}ruta}"
    );
    // KaTeX no dibuja un espacio sin escapar en modo matemático.
    assert.equal(
        formatCostExpressionLatex(Cost.symbol("dato de longitud")),
        "\\mathrm{dato\\ de\\ longitud}"
    );
});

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
            .asymptotic.latex,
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

test("formatea logaritmos iterados como LaTeX anidado", () => {
    const report =
        new ComplexityReportBuilder()
            .build(
                new CompilationService()
                    .analyzeSource([
                        "incluir \"clrs.lib.std\"",
                        "RAIZ_RECURSIVA(n)",
                        "    si n > 1",
                        "        retornar RAIZ_RECURSIVA(RaizCuadrada(n))",
                        "    retornar 0"
                    ].join("\n"))
            );
    const latex = report.functions[0]
        .worst.asymptotic.latex;

    assert.equal(
        latex.includes(
            "\\log\\left(\\log\\left(n\\right)\\right)"
        ),
        true
    );
    assert.equal(
        latex.includes("\\log(log)"),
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
    assert.equal(enumeration.best.conclusion.latex, "\\Theta\\left(n \\cdot (n - k)!\\right)");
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
