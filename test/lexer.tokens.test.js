import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { tryParseSource } from "../src/language/LanguageFrontend.js";
import { tokenize } from "../src/lexer/Lexer.js";
import { KEYWORDS, LITERALS } from "../src/lexer/tokens/Index.js";

/** Nombre y texto de cada símbolo, sin los saltos de línea. */
function read(source) {
    return tokenize(source)
        .filter(token => token.tokenType.name !== "NewLine")
        .map(token => [token.tokenType.name, token.image]);
}

test("una palabra reservada sólo lo es entera: puede empezar o terminar un nombre", () => {
    const words = [...KEYWORDS, ...LITERALS].map(token => token.LABEL).filter(label => /^(?:[a-z]+|[A-Z]+)$/u.test(label));

    assert.ok(words.includes("si") && words.includes("VERDAD") && words.includes("NULO"));

    for (const word of words.filter(word => !["numero", "cadena", "identificador"].includes(word))) {
        assert.notEqual(read(word)[0][0], "Identifier", word);

        for (const name of [`${word}ERO`, `${word}s`, `${word}1`, `${word}_`, `_${word}`, `es${word}`, word.toUpperCase() === word ? word.toLowerCase() : word.toUpperCase()]) {
            assert.deepEqual(read(`${name} = 1`)[0], ["Identifier", name], name);
        }
    }
});

test("los números admiten decimales y notación científica", () => {
    assert.deepEqual(read("0 12 3.50 1e3 2.5E-2 1E+3"), [
        ["NumberLiteral", "0"], ["NumberLiteral", "12"], ["NumberLiteral", "3.50"],
        ["ScientificLiteral", "1e3"], ["ScientificLiteral", "2.5E-2"], ["ScientificLiteral", "1E+3"]
    ]);

    for (const source of ["x = 1.", "x = .5", "x = 1.2.3", "x = 12abc", "x = 1 000", "x = 1_000"]) {
        assert.equal(tryParseSource(source).ok, false, source);
    }
});

test("una cadena termina en su línea y admite comillas escapadas", () => {
    assert.deepEqual(read(String.raw`"" "a" "dijo \"hola\"" "C:\dir\\" "// no es un comentario"`), [
        ["StringLiteral", '""'], ["StringLiteral", '"a"'], ["StringLiteral", String.raw`"dijo \"hola\""`],
        ["StringLiteral", String.raw`"C:\dir\\"`], ["StringLiteral", '"// no es un comentario"']
    ]);

    for (const source of ['x = "a\nb"', 'x = "a\r\nb"', 'x = "a\\\nb"']) {
        const [error] = tryParseSource(source).errors;

        assert.equal(error.code, "CLRS_LEXICAL_ERROR", source);
        assert.deepEqual(error.diagnostics.map(({ location }) => location.startLine), source.includes('b"') ? [1, 2] : [1], source);
    }

    // El resaltado del editor tampoco pasa de la línea.
    const grammar = JSON.parse(readFileSync(new URL("../extension/syntaxes/clrs.tmLanguage.json", import.meta.url), "utf8"));
    assert.equal(new RegExp(grammar.repository.strings.patterns[0].end, "u").exec("sin cerrar").index, 10);
});

test("una cadena de varios megabytes no agota la pila", () => {
    const text = `"${"a".repeat(6_000_000)}"`;

    assert.equal(read(text)[0][1].length, text.length);
});
