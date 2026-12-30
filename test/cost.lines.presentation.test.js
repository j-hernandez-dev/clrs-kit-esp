import test from "node:test";
import assert from "node:assert/strict";

import { CLRSCostDecorator } from "../extension/providers/DecoratorProvider.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "./support/ComplexityCoverage.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { complexityVariantsCatalog } from "./fixtures/complexity-variants-catalog.js";
import { withLibraries } from "./support/LibraryPrograms.js";

const INSERTION = [
    "incluir \"clrs.lib.std\"",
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

test("las estructuras de control muestran órdenes y el costo completo va al hover", () => {
    const lines = byLine(presentCostLines(analyze(INSERTION)));

    assert.equal(lines.get(1).text, "Θ(n) │ Θ(n^2)");
    assert.equal(lines.get(2).text, "Θ(n) │ Θ(n^2)");
    assert.equal(lines.get(5).text, "Θ(1) │ Θ(j)");
    // Las instrucciones simples conservan su costo operacional.
    assert.equal(lines.get(3).text, "c");

    // El hover conserva el costo completo, las entradas testigo y t_j.
    assert.match(lines.get(5).hover, /entre `c` \(con arreglos constantes/u);
    assert.match(lines.get(5).hover, /y `c \+ 3c max\(0, j\)` \(con arreglos en orden descendente/u);
    assert.match(lines.get(5).hover, /Con `t_j` vueltas: `c \+ 3c·t_j`/u);
    assert.match(lines.get(5).hover, /entre `0` y `max\(0, j\)` según los datos/u);
    // El de la declaración da la regla, el testigo y la función de costo.
    assert.match(lines.get(1).hover, /Peor caso\*\* — Orden ajustado: `Θ\(n\^2\)`/u);
    assert.match(lines.get(1).hover, /Entrada testigo: arreglos en orden descendente con valores distintos/u);
    assert.match(lines.get(1).hover, /Función de costo: `TINSERCION\(A\) = /u);
});

test("órdenes iguales en ambos casos se muestran una sola vez", () => {
    const search = byLine(presentCostLines(analyze([
        "incluir \"clrs.lib.std\"",
        "BUSCA(A[], x)",
        "    para i = 0 hasta Longitud(A) - 1",
        "        si A[i] == x",
        "            retornar i",
        "    retornar -1"
    ])));
    const selection = byLine(presentCostLines(analyze([
        "incluir \"clrs.lib.std\"",
        "SELECCION(A[])",
        "    n = Longitud(A)",
        "    para i = 0 hasta n - 2",
        "        m = i",
        "        para j = i + 1 hasta n - 1",
        "            si A[j] < A[m]",
        "                m = j",
        "        t = A[i]",
        "        A[i] = A[m]",
        "        A[m] = t",
        "    retornar A"
    ])));

    assert.equal(search.get(2).text, "Θ(1) │ Θ(n)");
    assert.equal(search.get(3).text, "Θ(1)");
    assert.equal(selection.get(3).text, "Θ(n^2)");
    assert.equal(selection.get(5).text, "Θ(n - i)");
    assert.equal(selection.get(2).text, "2c");
});

test("una recursión decora cada línea de su código una sola vez", () => {
    const lines = presentCostLines(analyze([
        "FIB(n)",
        "    si n <= 1",
        "        retornar n",
        "    retornar FIB(n - 1) + FIB(n - 2)"
    ]));

    // La rama `sino` que agrega la normalización de retornos tempranos no
    // tiene línea propia: lo que sigue al `si` se decora en su línea.
    assert.deepEqual(
        lines.map(line => [line.line, line.text]),
        [
            [0, "Θ(1.618034^n)"],
            [1, "Θ(1)"],
            [2, "c"],
            [3, "c + TFIB(n - 1) + TFIB(n - 2)"]
        ]
    );
    // La invocación conserva su costo y da en el hover el orden llamado.
    assert.match(lines[3].hover, /`FIB`: mejor caso Θ\(1\.618034\^n\)/u);
});

test("una instrucción después de un retorno temprano se decora una vez aunque se copie", () => {
    // El `sino si` no retorna: el `para` y el `retornar` se copian en su
    // rama y en la rama implícita que agrega la normalización.
    const lines = presentCostLines(analyze([
        "F(A[], p, r)",
        "    si p >= r",
        "        retornar 0",
        "    sino si A[p] > 0",
        "        x = 1",
        "    para i = p hasta r",
        "        escribir i",
        "    retornar F(A, p + 1, r)"
    ]));
    const counts = new Map();

    for (const line of lines) {
        counts.set(line.line, (counts.get(line.line) ?? 0) + 1);
    }

    assert.ok(
        [...counts.values()].every(count => count === 1),
        JSON.stringify(lines.map(line => [line.line, line.text]))
    );
    assert.deepEqual([...counts.keys()].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);

    const loop = lines.find(line => line.line === 5);

    assert.equal(loop.text, "Θ(n)");
    assert.match(loop.hover, /aparece en 2 caminos del análisis/u);
});

test("en quicksort, el si recursivo toma el orden de la función y las llamadas su costo", () => {
    const lines = byLine(presentCostLines(analyze([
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
        "    retornar i + 1",
        "QUICKSORT(A[], p, r)",
        "    si p < r",
        "        q = PARTICION(A, p, r)",
        "        QUICKSORT(A, p, q - 1)",
        "        QUICKSORT(A, q + 1, r)"
    ])));

    assert.equal(lines.get(3).text, "Θ(r - p)");
    assert.equal(lines.get(14).text, "Ω(n log n) │ O(n^2)");
    assert.equal(lines.get(15).text, "c + TPARTICION(A, p, r)");
    assert.equal(lines.get(16).text, "TQUICKSORT(A, p, ⟨PARTICION⟩ - 1)");
    assert.match(lines.get(15).hover, /`PARTICION`: mejor caso Θ\(r - p\), peor caso Θ\(r - p\)/u);
    assert.match(lines.get(16).hover, /`⟨PARTICION⟩` es el valor que devolvió `PARTICION` en la línea 16: entre `p` y `r`/u);
});

test("un resultado condicionado conserva sus condiciones en línea", () => {
    const lines = byLine(presentCostLines(analyze([
        "incluir \"clrs.lib.std\"",
        "MINIMO(n, m, k)",
        "    c = 0",
        "    para i = 1 hasta Minimo(n, m + k)",
        "        c = c + 1",
        "    retornar c"
    ])));

    assert.equal(lines.get(1).text, "Θ(n) [k + m - n >= 0]");
    assert.equal(lines.get(3).text, "Θ(n) [k + m - n >= 0]");
    assert.match(lines.get(3).hover, /Condiciones: k \+ m - n >= 0/u);
});

test("una condición que vale para entradas grandes no acompaña al orden de una línea", () => {
    const lines = byLine(presentCostLines(analyze([
        "BUSCA(A[], x)",
        "    p = 0",
        "    r = Longitud(A) - 1",
        "    mientras p <= r",
        "        q = Piso((p + r) / 2)",
        "        si A[q] == x",
        "            retornar q",
        "        si A[q] < x",
        "            p = q + 1",
        "        sino",
        "            r = q - 1",
        "    retornar -1"
    ])));

    // `n + 1 > 1` siempre se cumple a escala, como en la conclusión de la función.
    assert.equal(lines.get(1).text, "Θ(1) │ Θ(log n)");
    assert.equal(lines.get(4).text, "Θ(1) │ Θ(log n)");
    assert.doesNotMatch(lines.get(4).hover, /Condiciones/u);

    // Un índice no crece con la entrada: su condición se queda.
    const nested = byLine(presentCostLines(analyze([
        "F(A[])",
        "    para i = 1 hasta Longitud(A)",
        "        j = 1",
        "        mientras j < i",
        "            j = j * 2"
    ])));

    assert.equal(nested.get(4).text, "Θ(log i) [i > 1]");
});

test("una línea con orden no tiene nada pendiente", () => {
    const lines = byLine(presentCostLines(analyze([
        "F(n, k)",
        "    para i = n bajahasta k paso 3",
        "        para j = 1 hasta i",
        "            escribir j"
    ])));

    // El orden de la línea depende de `i`, que es una variable suya.
    assert.equal(lines.get(2).text, "Θ(i)");
    assert.doesNotMatch(lines.get(2).hover, /Pendiente/u);
    assert.doesNotMatch(lines.get(0).hover, /Pendiente/u);
    assert.match(lines.get(1).hover, /`i'` numera las vueltas del ciclo de `i`, desde 0/u);
    assert.match(lines.get(1).hover, /max\(0, n - 3i'\)/u);
});

test("el valor con el que una variable sale de un ciclo se explica como tal", () => {
    const merge = complexityReferenceCatalog.find(({ id }) => id === "merge-sort");
    const lines = presentCostLines(analyze(merge.source.split("\n")));
    const [header] = lines.filter(({ kind }) => kind === "function");

    assert.match(header.hover, /5c\(⟨i⟩ \+ ⟨j⟩\)/u);
    assert.match(header.hover, /- `⟨i⟩` es el valor de `i` al salir del ciclo de la línea \d+: entre `0` y `1 \+ q - p`\./u);
    assert.doesNotMatch(header.hover, /`⟨[ij]⟩` es el valor que devolvió/u);
});

test("los nombres largos de un producto no se juntan en uno solo", () => {
    const lines = byLine(presentCostLines(analyze([
        "AREA(base, altura)",
        "    para i = 1 hasta base * altura",
        "        escribir i",
        "DOBLE(base, altura)",
        "    AREA(base * altura, 2)"
    ])));

    assert.equal(lines.get(4).text, "TAREA(altura·base, 2)");
    assert.match(lines.get(1).hover, /max\(0, altura·base\)/u);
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

test("el decorador adjunta la explicación como hover de cada costo", async () => {
    const decorations = await decorate(INSERTION);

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

test("cobertura, informe y cabecera conservan la misma afirmación en referencias y variantes", () => {
    const builder = new ComplexityReportBuilder();

    for (const entry of [...complexityReferenceCatalog, ...complexityVariantsCatalog]) {
        const report = analyze(entry.source.split("\n"));
        const functions = builder.build(report).functions;
        const target = functions.find(item => item.name === entry.functionName);
        const coverage = summarizeComplexityCoverage({
            report, functionName: entry.functionName, scenario: "both"
        }).functions.find(item => item.name === entry.functionName);
        assert.ok(target && coverage, entry.id);
        for (const name of ["best", "worst"]) {
            const details = coverage.scenarios[name];
            const { conclusion, asymptotic } = target[name];
            const label = `${entry.id}/${name}`;
            assert.equal(asymptotic.notation, details.notation, label);
            assert.deepEqual(asymptotic.conditions, details.conditions, label);
            assert.equal(
                conclusion.operator === "Θ" && !conclusion.conditional,
                details.outcome === "exact",
                label
            );
            if (details.outcome === "upper-bound") {
                assert.equal(conclusion.operator, "O", label);
            } else if (details.outcome === "lower-bound") {
                assert.equal(conclusion.operator, "Ω", label);
            } else if (details.notation === "O(?)") {
                assert.equal(conclusion.kind, "unknown", label);
                assert.equal(conclusion.proof.verified, false, label);
            }
        }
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

test("en una recursión, el hover y el informe dicen qué es el n del orden", () => {
    const cases = [
        [
            [
                "SUMA(A[], i)",
                "    si i >= Longitud(A)",
                "        retornar 0",
                "    retornar A[i] + SUMA(A, i + 1)"
            ],
            "Longitud(A) - i"
        ],
        [
            [
                "BUSCA(A[], x, p, r)",
                "    si p > r",
                "        retornar -1",
                "    q = Piso((p + r) / 2)",
                "    si A[q] == x",
                "        retornar q",
                "    si A[q] < x",
                "        retornar BUSCA(A, x, q + 1, r)",
                "    retornar BUSCA(A, x, p, q - 1)"
            ],
            "r - p + 1"
        ],
        [
            [
                "MCD(a, b)",
                "    si b == 0",
                "        retornar a",
                "    retornar MCD(b, a % b)"
            ],
            "b"
        ]
    ];

    for (const [source, measure] of cases) {
        const report = analyze(source);
        const header = presentCostLines(report).find(line => line.kind === "function");
        const worst = new ComplexityReportBuilder().build(report).functions[0].worst;

        assert.ok(
            header.hover.includes(`el \`n\` del orden es la medida \`${measure}\``),
            header.hover
        );
        assert.equal(worst.bounds.measure, measure, source[0]);
    }

    // Sin recursión, o si la medida ya se llama n, no hay nada que aclarar.
    for (const source of [
        INSERTION,
        [
            "FACTORIAL(n)",
            "    si n <= 1",
            "        retornar 1",
            "    retornar n * FACTORIAL(n - 1)"
        ]
    ]) {
        const header = presentCostLines(analyze(source)).find(line => line.kind === "function");

        assert.doesNotMatch(header.hover, /del orden es la medida/u, source[0]);
    }
});

class FakeMarkdown {
    constructor(value) {
        this.value = value;
    }
}

async function decorate(source) {
    const report = analyze(source);
    const decorations = [];
    const decorator = new CLRSCostDecorator({
        documentAnalysisService: {
            analyzeDocumentAsync: async () => ({ getDocumentCostAnalysisResult: () => ({ ok: true, value: report }) }), onDidInvalidate() {}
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

    await decorator.update({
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
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    return new CostAnalysisVisitor().costAnalysis(ast);
}
