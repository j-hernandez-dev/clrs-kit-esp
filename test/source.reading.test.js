import test from "node:test";
import assert from "node:assert/strict";

import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { SourceReading } from "../src/language/intelligence/SourceReading.js";
import { Identifier } from "../src/lexer/tokens/Index.js";
import { getSemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { createRandom, createValidPrograms, programText } from "./support/RandomPrograms.js";

/**
 * La lectura del documento que usa el editor. Debe decir lo mismo que el análisis
 * semántico en un programa correcto y seguir respondiendo mientras se escribe.
 */

function analyze(sourceCode) {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost: () => null
    }).analyzeDocument({ uri: "file:///lectura.clrs", version: 1, getText: () => sourceCode });
}

function randomSources(seed, count) {
    return Array.from(createValidPrograms(createRandom(seed), count, source => analyze(source).ok), program => programText(program));
}

/** Un texto y la posición de su «|». */
function parseCursor(marked) {
    const lines = marked.slice(0, marked.indexOf("|")).split("\n");

    return { sourceCode: marked.replace("|", ""), position: { line: lines.length, column: lines.at(-1).length + 1 } };
}

/** Los nombres que se ven en el cursor: los de la función actual llevan «*». */
function visible(marked) {
    const { sourceCode, position } = parseCursor(marked);

    return new SourceReading(sourceCode).visibleAt(position)
        .map(({ name, local }) => name.name + (local ? "*" : ""))
        .sort()
        .join(" ");
}

const PROGRAM = [
    "base = 1",
    "F(n)",
    "    total = 0",
    "    para i = 1 hasta n",
    "        parcial = i",
    "        total = total + parcial",
    "    si total > 3",
    "        extra = 1",
    "        escribir extra",
    "    retornar total",
    "G(m)",
    "    Interna(k)",
    "        local = k",
    "        retornar local",
    "    propia = m",
    "    retornar Interna(propia)",
    "si base > 0",
    "    interno = 2",
    "    escribir interno",
    "escribir F(3)",
    "tarde = 5"
];

test("mientras se escribe se ven los mismos nombres que en un programa correcto", () => {
    const cases = [
        [6, "        ", "F G base i* n* parcial* tarde total*"],
        [9, "        ", "F G base extra* n* tarde total*"],
        [10, "    ", "F G base n* tarde total*"],
        [13, "        ", "F G Interna base k* local* m propia tarde"],
        [15, "    ", "F G Interna* base m* propia* tarde"],
        [19, "    ", "F G base interno"],
        [20, "", "F G base"]
    ];

    for (const [line, indent, expected] of cases) {
        // Una línea en blanco, una palabra suelta, una instrucción a medias y una llamada sin cerrar.
        for (const written of ["|", "p|", "x = |", "escribir F(1, |", "si |"]) {
            const lines = PROGRAM.toSpliced(line, 0, indent + written);

            assert.equal(visible(lines.join("\n")), expected, `línea ${line + 1}: ${written}`);
        }
    }
});

test("el cuerpo de una función que se empieza a escribir ya conoce sus parámetros", () => {
    assert.equal(visible("F(datos[], n)\n    |"), "datos* n*");
    assert.equal(visible("para i = 1 hasta 3\n    |"), "i");
    assert.equal(visible("F(datos[], n)\n|"), "");
    assert.equal(visible("F()\n    // Subproceso sin instrucciones\n|"), "F");
    assert.equal(visible("F(a,\n  b)  /* x\n  y */\n    // Subproceso sin instrucciones\n    |"), "F a* b*");
});

test("una función que asigna un nombre no ofrece el de fuera", () => {
    // Leerlo antes sería un error: en toda la función es una variable local.
    assert.equal(visible("total = 1\nF()\n    |\n    total = 2\n    retornar total"), "F");
    assert.equal(visible("total = 1\nF()\n    |\n    retornar total"), "F total");
    // Escribir en una posición no asigna el nombre: el arreglo es el de fuera.
    assert.equal(visible("A = []\nF()\n    A[0] = 1\n    |"), "A F");
    assert.equal(visible("A[0] = 1\n|"), "");
});

test("un paréntesis sin cerrar no oculta el resto del documento", () => {
    for (const line of ["x = Medir(1, ", "x = (1 + [2, ", "escribir \"hola"]) {
        assert.equal(visible(`${line}\nMedir(a)\n    b = a\n    retornar b\nfinal = 1\n|`),
            `Medir final${line.startsWith("x") ? " x" : ""}`, line);
    }
});

test("cada nombre se refiere a la misma declaración que en el análisis semántico", () => {
    let checked = 0;

    for (const sourceCode of randomSources(20261225, 250)) {
        const reading = new SourceReading(sourceCode);
        const index = getSemanticNavigationIndex(analyze(sourceCode));

        for (const token of reading.tokens.filter(({ tokenType }) => tokenType === Identifier)) {
            const symbol = index.findSymbol({ line: token.startLine, column: token.startColumn });
            const definition = index.getDefinition(symbol)?.location;
            const name = reading.find(token);

            assert.deepEqual(
                name && [name.token.startLine, name.token.startColumn, name.kind],
                definition == null ? null : [definition.startLine, definition.startColumn, index.findOccurrence(
                    { line: token.startLine, column: token.startColumn }).symbolKind],
                `${token.image} en ${token.startLine}:${token.startColumn}\n${sourceCode}`
            );
            checked += 1;
        }
    }

    assert.ok(checked > 3000, String(checked));
});

test("se ofrece un nombre justo donde se puede leer", () => {
    const random = createRandom(7);
    const names = ["a", "b", "c", "total", "dato", "i", "j", "n", "F", "G", "Medir"];

    for (const sourceCode of randomSources(11, 40)) {
        const lines = sourceCode.trimEnd().split("\n");
        const line = Math.floor(random() * lines.length);
        // Al comienzo de una rama no cabe otra instrucción.
        const at = lines.findIndex((text, index) => index >= line && !/^\s*sino/u.test(text));

        if (at < 0 || lines[at].startsWith("incluir")) { continue; }

        const indent = /^ */u.exec(lines[at])[0];
        const offered = new Set(visible(lines.toSpliced(at, 0, `${indent}|`).join("\n")).replaceAll("*", "").split(" "));

        for (const name of names) {
            const written = lines.toSpliced(at, 0, `${indent}escribir ${name}`).join("\n");

            assert.equal(offered.has(name), analyze(written).ok, `${name} en la línea ${at + 1}\n${written}`);
        }
    }
});

test("una palabra se reconoce también con el cursor justo después, y nunca en un texto", () => {
    const word = marked => {
        const { sourceCode, position } = parseCursor(marked);

        return new SourceReading(sourceCode).wordAt(position)?.image ?? null;
    };

    for (const marked of ["|total = 1", "to|tal = 1", "total| = 1", "x = F(total|)"]) {
        assert.equal(word(marked), "total", marked);
    }

    for (const marked of ["// to|tal", "/* total| */", "x = \"to|tal\"", "x = \"total|", "x = 1|2", "|", "x = | 1"]) {
        assert.equal(word(marked), null, marked);
    }
});

test("distingue el código de los comentarios y las cadenas", () => {
    const isText = marked => {
        const { sourceCode, position } = parseCursor(marked);

        return new SourceReading(sourceCode).isText(position);
    };

    for (const marked of [
        "// no|ta", "x = 1 // |", "/* a| */", "/* a\n|\n*/", "/* sin cerrar\n\n|", "x = \"a|b\"", "x = \"|\"", "x = \"sin cerrar |",
        "incluir \"./|\"", "x = \"a // b|\""
    ]) {
        assert.equal(isText(marked), true, marked);
    }

    for (const marked of ["|", "x = |", "x = \"a\"|", "x = \"a // b\" + |", "/* a */ |", "x = 1 / |2", "x = \"sin cerrar\n|", "// nota\n|"]) {
        assert.equal(isText(marked), false, marked);
    }
});

test("la llamada en curso es la más interna que tiene nombre", () => {
    const call = marked => {
        const { sourceCode, position } = parseCursor(marked);
        const found = new SourceReading(sourceCode).callAt(position);

        return found && `${found.callee.image} ${found.position}`;
    };

    for (const [marked, expected] of [
        ["F(|", "F 0"], ["F(1, |)", "F 1"], ["F(1, G(2), |)", "F 2"], ["F(1, G(2, |), 3)", "G 1"],
        ["F(1, 2 y (3|", "F 1"], ["F(1, no (|3))", "F 1"], ["si (F(1, |", "F 1"], ["F([1, 2, |], 3)", "F 0"],
        ["F(\"a, b\", |)", "F 1"], ["F(\n    1,\n    |\n)", "F 1"], ["F(1,\n    |", "F 1"],
        ["F(1)|", null], ["si (|", null], ["F(1\nx = |", null], ["|F(1)", null], ["(1 + |", null]
    ]) {
        assert.equal(call(marked), expected, marked);
    }
});

test("la función de una línea es la más interna que la contiene", () => {
    const reading = new SourceReading(PROGRAM.join("\n"));
    const names = PROGRAM.map((_, index) => reading.functionAt(index + 1)?.name ?? null);

    assert.deepEqual(names, [
        null, ...Array(9).fill("F"), "G", ...Array(3).fill("Interna"), "G", "G", ...Array(5).fill(null)
    ]);
});
