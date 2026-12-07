import test from "node:test";
import assert from "node:assert/strict";

import { CLRSCostDecorator } from "../extension/providers/DecoratorProvider.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";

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

test("la cabecera muestra mejor │ peor y el ciclo dependiente de datos usa t_j", () => {
    const lines = byLine(presentCostLines(analyze(INSERTION)));

    assert.equal(lines.get(0).text, "Θ(n) │ Θ(n^2)");
    assert.equal(lines.get(4).text, "c + 3c·t_j, t_j = 0 │ max(0, j)");
    assert.equal(lines.get(2).text, "c");

    // El hover nombra las entradas que realizan cada costo de la línea.
    assert.match(lines.get(4).hover, /Mejor caso: `c` \(con arreglos constantes/u);
    assert.match(lines.get(4).hover, /Peor caso: `c \+ 3c max\(0, j\)` \(con arreglos en orden descendente/u);
    assert.match(lines.get(4).hover, /`t_j` es el número de vueltas del ciclo en cada iteración de `j`/u);
    // y el de la función, la regla y el testigo de cada escenario.
    assert.match(lines.get(0).hover, /Peor caso\*\* — Orden ajustado: `Θ\(n\^2\)`/u);
    assert.match(lines.get(0).hover, /Entrada testigo: arreglos en orden descendente con valores distintos/u);
});

test("un costo que cambia con la entrada sin un ciclo de datos se muestra como mejor │ peor", () => {
    const lines = byLine(presentCostLines(analyze([
        "BUSCA(A[], x)",
        "    para i = 0 hasta LONG(A) - 1",
        "        si A[i] == x",
        "            retornar i",
        "    retornar -1"
    ])));

    assert.equal(lines.get(0).text, "Θ(1) │ Θ(n)");
    assert.match(lines.get(1).text, / │ /u);
    assert.equal(lines.get(1).kind, "range");
});

test("lo desconocido se muestra como ? con un código breve y su motivo", () => {
    const lines = byLine(presentCostLines(analyze([
        "LIMITE_MUTABLE(n)",
        "    i = 0",
        "    mientras i < n",
        "        i = i + 1",
        "        n = n + 1"
    ])));

    assert.equal(lines.get(0).text, "? ITERATION_BOUND_MUTATED");
    assert.equal(lines.get(2).text, "? ITERATION_BOUND_MUTATED");
    assert.match(
        lines.get(2).hover,
        /`CLRS_ITERATION_BOUND_MUTATED`: El límite del ciclo cambia/u
    );
    // Las causas específicas van antes que el costo desconocido genérico.
    assert.ok(
        lines.get(0).hover.indexOf("ITERATION_BOUND_MUTATED") <
            lines.get(0).hover.indexOf("ASYMPTOTIC_UNKNOWN_COST")
    );
});

test("el decorador adjunta la explicación como hover de cada costo", () => {
    const decorations = decorate(INSERTION);

    assert.equal(
        decorations[0].renderOptions.after.contentText,
        " ⟶ Θ(n) │ Θ(n^2)"
    );
    assert.ok(
        decorations.every(decoration =>
            decoration.hoverMessage instanceof FakeMarkdown
        )
    );
    assert.match(decorations[0].hoverMessage.value, /\*\*INSERCION\*\*/u);
});

test("el costo en línea de la cabecera coincide con el informe en todo el catálogo", () => {
    const builder = new ComplexityReportBuilder();

    for (const entry of complexityReferenceCatalog) {
        const report = analyze(entry.source.split("\n"));
        const functions = builder.build(report).functions;
        const lines = presentCostLines(report)
            .filter(line => line.kind === "function");

        assert.equal(lines.length, functions.length, entry.id);

        for (const [index, item] of functions.entries()) {
            const claim = scenario =>
                scenario.conclusion.kind === "unknown"
                    ? "?"
                    : scenario.asymptotic.conditions.length === 0
                        ? scenario.conclusion.notation
                        : `${scenario.conclusion.notation} [${scenario.asymptotic.conditions.join(", ")}]`;
            const best = claim(item.best);
            const worst = claim(item.worst);
            const expected = best === worst ? best : `${best} │ ${worst}`;
            const actual = lines[index].text.replace(/\? \S+/gu, "?");

            assert.equal(actual, expected, `${entry.id}: ${item.name}`);
        }
    }
});

class FakeMarkdown {
    constructor(value) {
        this.value = value;
    }
}

function decorate(source) {
    const report = analyze(source);
    const decorations = [];
    const decorator = new CLRSCostDecorator({
        analyzeCostUseCase: {
            execute() {
                return { ok: true, value: report };
            }
        },
        vscodeApi: {
            Range: class {
                constructor(startLine, startCharacter) {
                    this.start = { line: startLine, character: startCharacter };
                }
            },
            ThemeColor: class {},
            MarkdownString: FakeMarkdown,
            DecorationRangeBehavior: { OpenClosed: "OpenClosed" },
            window: {
                createTextEditorDecorationType() {
                    return { dispose() {} };
                }
            }
        },
        viewState: { showCost: true },
        languageId: "clrs-es"
    });

    decorator.update({
        document: {
            languageId: "clrs-es",
            lineCount: source.length,
            lineAt: index => ({ text: source[index] }),
            getText: () => source.join("\n")
        },
        setDecorations(_type, values) {
            decorations.push(...values);
        }
    });

    return decorations;
}

function byLine(lines) {
    return new Map(lines.map(line => [line.line, line]));
}

function analyze(lines) {
    const { ast } = parseSource(lines.join("\n"));

    new SemanticAnalyzer().analyze(ast);

    return new CostAnalysisVisitor().costAnalysis(ast);
}
