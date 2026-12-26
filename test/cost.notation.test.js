import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { displayKey, formatInlineCost } from "../src/complex/algebra/CostExpressionDisplay.js";
import { CostExpressionFactory as Cost } from "../src/complex/algebra/CostExpressionFactory.js";
import { formatCostExpression } from "../src/complex/algebra/CostExpressionFormatter.js";
import { exitValueExpression, loopExitId, returnedValueId } from "../src/complex/algebra/ExitValue.js";
import { InternalCall } from "../src/complex/algebra/InternalCall.js";
import { turnName } from "../src/complex/algebra/InternalNameMark.js";
import { readableNames } from "../src/complex/algebra/ReadableNames.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { formatCostExpressionLatex } from "../src/complex/report/CostExpressionLatexFormatter.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { nameNotes } from "../src/complex/report/NameNotes.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { complexitySoundnessCatalog } from "./fixtures/complexity-soundness-catalog.js";
import { complexityVariantsCatalog } from "./fixtures/complexity-variants-catalog.js";
import { withLibraries } from "./support/LibraryPrograms.js";

const katex = createRequire(new URL("../frontend/package.json", import.meta.url))("katex");

const k = value => Cost.constant(value);
const [n, m, c, i] = ["n", "m", "c", "i"].map(name => Cost.symbol(name));
const sum = (...terms) => Cost.sum(terms);
const product = (...factors) => Cost.product(factors);
const log = (argument, base = 2) => Cost.logarithm(argument, k(base));

/** Cómo se escribe cada expresión en texto y en LaTeX. */
function assertNotation(cases) {
    for (const [expression, text, latex] of cases) {
        assert.equal(formatCostExpression(expression), text);
        assert.equal(formatCostExpressionLatex(expression), latex, text);
    }
}

test("un término negativo se resta en lugar de sumarse", () => {
    assertNotation([
        [sum(n, product(k(-3), i)), "n - 3i", "n - 3 \\cdot i"],
        [sum(product(k(-1), i), n), "n - i", "n - i"],
        [product(k(-1), n), "-n", "-n"],
        [product(k(-1), sum(n, k(1))), "-(n + 1)", "-\\left(n + 1\\right)"],
        [Cost.difference(n, product(k(-2), c)), "n + 2c", "n + 2 \\cdot c"],
        [Cost.difference(n, sum(c, k(4))), "n - (c + 4)", "n - \\left(c + 4\\right)"],
        [Cost.power(k(2), product(k(-1), n)), "2^(-n)", "{2}^{-n}"],
        [Cost.power(k(-2), n), "(-2)^n", "{\\left(-2\\right)}^{n}"],
        [Cost.quotient(product(k(-1), n), k(2)), "-n / 2", "-\\frac{n}{2}"],
        [product(k(-2), k(-3), n), "-2(-3)n", "-2 \\cdot \\left(-3\\right) \\cdot n"]
    ]);
});

test("dos factores sólo se juntan si no se leen como otra cosa", () => {
    const [base, height] = ["base", "altura"].map(name => Cost.symbol(name));

    assertNotation([
        [product(k(2), n, c), "2nc", "2 \\cdot n \\cdot c"],
        [product(height, base), "altura·base", "\\mathrm{altura} \\cdot \\mathrm{base}"],
        [product(k(3), c, base), "3c·base", "3 \\cdot c \\cdot \\mathrm{base}"],
        [product(base, sum(n, k(1))), "base·(n + 1)", "\\mathrm{base} \\cdot \\left(n + 1\\right)"],
        [product(n, k(2)), "n·2", "n \\cdot 2"],
        [product(k(2), product(k(3), c)), "2·3c", "2 \\cdot 3 \\cdot c"],
        [product(Cost.power(n, k(2)), c), "n^2·c", "{n}^{2} \\cdot c"],
        [product(log(n), c), "(log_2 n)c", "\\log_{2}\\left(n\\right) \\cdot c"],
        [product(k(2), Cost.maximum([k(0), n]), c), "2 max(0, n)c", "2 \\cdot \\max\\left(0, n\\right) \\cdot c"],
        [product(k(2), Cost.call("TF", [n])), "2TF(n)", "2 \\cdot \\mathrm{TF}\\left(n\\right)"],
        [Cost.power(log(n), k(2)), "(log_2 n)^2", "{\\left(\\log_{2}\\left(n\\right)\\right)}^{2}"]
    ]);
});

test("un número calculado no arrastra sus decimales y los que escribe el usuario quedan igual", () => {
    assertNotation([
        [k(Math.log2(6)), "2.584963", "2.584963"],
        [k(0.125), "0.125", "0.125"],
        [Cost.power(n, k(1 / 3)), "n^(1/3)", "{n}^{1/3}"],
        [Cost.power(n, k(1.5)), "n^1.5", "{n}^{1.5}"],
        [Cost.power(n, k(1.584963)), "n^1.584963", "{n}^{1.584963}"],
        [k(1e-9), "1e-9", "1 \\cdot 10^{-9}"]
    ]);
});

test("las operaciones del analizador no se escriben como funciones del programa", () => {
    const half = Cost.quotient(n, k(2));

    assertNotation([
        [Cost.call(InternalCall.FLOOR, [half]), "⌊n / 2⌋", "\\left\\lfloor \\frac{n}{2}\\right\\rfloor"],
        [Cost.call(InternalCall.CEILING, [half]), "⌈n / 2⌉", "\\left\\lceil \\frac{n}{2}\\right\\rceil"],
        [
            Cost.call(InternalCall.ROW_WIDTH, [Cost.symbol("M"), i]),
            "Longitud(M[i])", "\\mathrm{Longitud}\\left(M\\left[i\\right]\\right)"
        ],
        // La función de la biblioteca es la que escribió el usuario.
        [Cost.call("Piso", [half]), "Piso(n / 2)", "\\mathrm{Piso}\\left(\\frac{n}{2}\\right)"],
        [
            Cost.summation("i", k(1), n, i, 2),
            "Σ[i=1..n; paso 2] i", "\\sum_{\\substack{i=1 \\\\ \\text{paso } 2}}^{n} i"
        ]
    ]);
});

test("el LaTeX escapa lo que no es matemática", () => {
    for (const [expression, latex] of [
        [Cost.raw("costo_{x}\\ruta"), "\\text{costo\\_\\{x\\}\\textbackslash{}ruta}"],
        // KaTeX no dibuja un espacio sin escapar en modo matemático.
        [Cost.symbol("dato de longitud"), "\\mathrm{dato\\ de\\ longitud}"],
        [Cost.symbol("Longitud(A)"), "\\mathrm{Longitud}(A)"],
        [Cost.symbol("n1"), "n1"],
        [Cost.unknown("motivo"), "\\text{?}"]
    ]) {
        assert.equal(formatCostExpressionLatex(expression), latex);
    }
});

test("la vuelta de un ciclo y los valores acotados se escriben con los nombres del programa", () => {
    const turn = turnName("i");
    const exit = line => exitValueExpression(loopExitId("i", { startLine: line, startColumn: 5 }), k(0), n);
    const returned = exitValueExpression(returnedValueId("PARTICION", { startLine: 7, startColumn: 9 }), k(1), n);

    assertNotation([
        [
            Cost.summation(turn, k(0), n, sum(n, product(k(-3), Cost.symbol(turn)))),
            "Σ[i'=0..n] (n - 3i')", "\\sum_{i'=0}^{n} \\left(n - 3 \\cdot i'\\right)"
        ],
        // Si la fórmula ya usa `i'`, la vuelta toma otro nombre.
        [sum(Cost.symbol("i'"), Cost.symbol(turn)), "i' + i''", "i' + i''"],
        [Cost.difference(returned, k(1)), "⟨PARTICION⟩ - 1", "\\langle \\mathrm{PARTICION} \\rangle - 1"],
        [Cost.symbol(turn), "i'", "i'"]
    ]);

    // Dos momentos de la misma variable son dos valores: ni se juntan ni se cancelan.
    const twoLoops = sum(product(k(5), exit(5)), product(k(3), exit(9)));

    assert.equal(formatInlineCost(twoLoops), "5⟨i⟩_5 + 3⟨i⟩_9");
    assert.equal(formatInlineCost(Cost.difference(exit(5), exit(9))), "⟨i⟩_5 - ⟨i⟩_9");
    assert.equal(formatInlineCost(sum(exit(5), exit(5))), "2⟨i⟩");
    assert.notEqual(displayKey(exit(5)), displayKey(exit(9)));

    // Lo que se muestra junto comparte los nombres, y cada uno se explica.
    const names = readableNames(exit(5), exit(9), returned, Cost.symbol(turn));

    assert.equal(formatInlineCost(exit(5), names), "⟨i⟩_5");
    assert.deepEqual(nameNotes(names), [
        "i' numera las vueltas del ciclo de i, desde 0.",
        "⟨i⟩_5 es el valor de i al salir del ciclo de la línea 5: entre 0 y n.",
        "⟨i⟩_9 es el valor de i al salir del ciclo de la línea 9: entre 0 y n.",
        "⟨PARTICION⟩ es el valor que devolvió PARTICION en la línea 7: entre 1 y n."
    ]);
    assert.deepEqual(nameNotes(readableNames(sum(n, m))), []);
});

test("ningún catálogo enseña nombres internos, y KaTeX dibuja todas sus fórmulas", () => {
    // Los del analizador, un signo de más y los decimales de un cálculo.
    const INTERNAL = /#|@\d+:\d+|\b(?:salida|anchoFila|floor|ceil)\(|\+ -|\d\.\d{8}|callee-bound/u;
    const latex = new Set();
    const visit = (value, where) => {
        if (typeof value === "string") {
            assert.doesNotMatch(value, INTERNAL, where);
        } else if (value != null && typeof value === "object") {
            for (const [key, item] of Object.entries(value)) {
                if (key === "latex") {
                    latex.add(item);
                } else if (key !== "code") {
                    visit(item, `${where}/${key}`);
                }
            }
        }
    };

    for (const { id, title, source } of [
        ...complexityReferenceCatalog, ...complexityVariantsCatalog, ...complexitySoundnessCatalog
    ]) {
        const report = new CostAnalysisVisitor().costAnalysis(parseSource(withLibraries(source)).ast);

        visit(complexityReportBuilder.build(report).functions, id ?? title);
        visit(presentCostLines(report), id ?? title);
    }

    assert.ok(latex.size > 400);

    for (const formula of latex) {
        assert.doesNotMatch(formula, INTERNAL);
        assert.doesNotThrow(() => katex.renderToString(formula, { throwOnError: true, strict: "error" }), formula);
    }
});
