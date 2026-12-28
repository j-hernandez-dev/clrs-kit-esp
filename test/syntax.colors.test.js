import assert from "node:assert/strict";
import test from "node:test";

import { findCommentRanges } from "../src/language/SourceComments.js";
import { tokenizeSource } from "../src/language/LanguageFrontend.js";
import { ENTRY_FUNCTION_NAME, isLibraryType, libraryModuleOf } from "../src/standard-library/LibraryNames.js";
import { createFormattedProgram } from "./support/FormattedPrograms.js";
import { readScopes } from "./support/GrammarScopes.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/** El editor colorea cada pieza como la lee el lenguaje, esté donde esté. */

const KEYWORDS = /^(?:si|sino|mientras|para|hasta|bajahasta|paso|incluir|retornar|escribir|leer)$/u;
const PIECES = [
    "si", "sino", "sino si", "mientras", "para", "hasta", "bajahasta", "paso", "retornar", "escribir", "leer", "y", "o", "no", "VERDAD", "FALSO", "NULO",
    "a", "yo", "no_es", "total_2", "Longitud", "Principal", "Doble", "AfirmarIgual", "Reservar", "Entero32", ".clave", ".y", ".Longitud", "0", "12", "3.14", "1e5", "2.5E-3", "7e+2",
    "\"\"", "\"hola\"", "\"C:\\\\\"", "\"dijo \\\"no\\\"\"", "\"a\\nb\\\\n\"", "\"// y /* no */\"", "/* si 1 */", "/** dos\n * líneas */", "// y \"nada\"\n",
    "=", "==", "!=", "<=", ">=", "<", ">", "+", "-", "*", "/", "^", "%", "(", ")", "[", "]", ","
];

/**
 * El nombre que corresponde a una pieza; `next` es la siguiente, para distinguir una llamada.
 * `endsArgument`: después hay una coma o un paréntesis que cierra. `isField`: antes hay un punto.
 */
function expectedScope({ image, tokenType: { name } }, next, { endsArgument, isField }) {
    if (isField) { return next?.image === "(" ? "entity.name.function.member." : "variable.other.property."; }
    if (image === ".") { return "punctuation.accessor."; }
    if (KEYWORDS.test(image)) { return "keyword.control."; }
    if (/^(?:y|o|no)$/u.test(image)) { return "keyword.operator.logical."; }
    if (/^(?:VERDAD|FALSO)$/u.test(image)) { return "constant.language.boolean."; }
    if (image === "NULO") { return "constant.language.null."; }
    if (name === "StringLiteral") { return "string.quoted.double."; }
    if (name === "NumberLiteral" || name === "ScientificLiteral") { return "constant.numeric."; }
    if (name === "Identifier") {
        // Un tipo sólo se escribe como argumento.
        if (isLibraryType(image) && endsArgument) { return "support.type."; }
        if (next?.image !== "(") { return "variable.other."; }

        return libraryModuleOf(image) != null && !isLibraryType(image) ? "support.function."
            : image === ENTRY_FUNCTION_NAME ? "entity.name.function.main." : "entity.name.function.";
    }
    if (image === "=") { return "keyword.operator.assignment."; }
    if (/^[<>=!]/u.test(image)) { return "keyword.operator.comparison."; }

    return /^[-+*/^%]$/u.test(image) ? "keyword.operator.arithmetic." : "punctuation.";
}

function assertColors(source, tokens) {
    const scopes = readScopes(source);
    const describe = (start, end) => [...new Set(scopes.slice(start, end).map(names => names.join(" ")))].join(" | ");
    const covers = (start, end, expected) => scopes.slice(start, end).every(names => names.some(name => name.startsWith(expected)));

    tokens.forEach((token, index) => {
        const { image, startOffset } = token;
        // La gramática mira en la misma línea si después hay un paréntesis.
        const next = /^[^\S\n]*\(/u.test(source.slice(startOffset + image.length)) ? { image: "(" } : tokens[index + 1]?.image === "(" ? null : tokens[index + 1];

        assert.ok(covers(startOffset, startOffset + image.length, expectedScope(token, next, {
            endsArgument: /^[^\S\n]*[,)]/u.test(source.slice(startOffset + image.length)),
            isField: tokens[index - 1]?.image === "."
        })),
            `«${image}» es ${describe(startOffset, startOffset + image.length)} en:\n${source}`);
    });

    for (const { startOffset, endOffset } of findCommentRanges(source)) {
        const text = source.slice(startOffset, endOffset);

        [...text].forEach((character, index) => {
            if (character !== "\n") { assert.ok(covers(startOffset + index, startOffset + index + 1, "comment."), `Comentario en:\n${source}`); }
        });
    }
}

/** Las piezas que se ven; no los cambios de sangría. */
const readTokens = source => tokenizeSource(source, { isFragment: true }).filter(({ image }) => image.trim() && !/^<[A-Z]+>$/u.test(image));

test("el editor colorea cada pieza como la lee el lenguaje", () => {
    let read = 0;

    for (let seed = 1; seed <= 1500; seed += 1) {
        const random = createRandom(seed);
        let source = "";

        for (let count = 0; count < 14; count += 1) {
            source += pick(random, PIECES) + pick(random, [" ", " ", "  ", "\n"]);
        }

        let tokens;

        // Unas pocas mezclas no se pueden leer, como código después de un comentario de varias líneas.
        try { tokens = readTokens(source); } catch { continue; }
        assertColors(source, tokens);
        read += 1;
    }
    assert.ok(read > 1000, `sólo se leyeron ${read} mezclas`);
});

test("también en programas completos, con toda clase de formato", () => {
    for (let seed = 1; seed <= 150; seed += 1) {
        const source = createFormattedProgram(seed).replaceAll("\r\n", "\n");

        assertColors(source, readTokens(source));
    }
});

test("los campos de una estructura tienen su color, también los que se llaman como un operador", () => {
    const source = "Nodo\n    y : Real64  // si\n    o: Puntero\nz = (*p).y y p . o";
    const scopes = readScopes(source);
    const at = (text, from = 0) => scopes[source.indexOf(text, from)].at(-1);

    assert.deepEqual([at("y :"), at(":"), at("Real64"), at("// si"), at("o: "), at("Puntero")], [
        "variable.other.property.clrs", "punctuation.separator.type.clrs", "support.type.clrs",
        "comment.line.double-slash.clrs", "variable.other.property.clrs", "support.type.clrs"
    ]);
    assert.deepEqual([at("y y"), at("y p"), at("o", source.length - 1)],
        ["variable.other.property.clrs", "keyword.operator.logical.clrs", "variable.other.property.clrs"]);
});

test("unas comillas sin cerrar o una secuencia de escape no cambian el color de lo que sigue", () => {
    const at = (source, text) => readScopes(source)[source.lastIndexOf(text)];

    assert.ok(at("x = \"sin cerrar\ny = 1", "y").includes("keyword.operator.logical.clrs"));
    assert.ok(at("x = \"sin cerrar\nz = 1", "z").includes("variable.other.assignment.clrs"));
    assert.ok(at(String.raw`x = "a\nb"`, String.raw`\n`).includes("constant.character.escape.clrs"));
    // Dos barras seguidas son texto, y las comillas cierran la cadena.
    assert.deepEqual(at(String.raw`x = "C:\\" + z`, "z"), ["variable.other.clrs"]);
    assert.equal(at(String.raw`x = "C:\\nuevo"`, String.raw`\n`).includes("constant.character.escape.clrs"), false);
    assert.ok(at("a */ b", "*/").includes("invalid.illegal.comment-end.clrs"));
});
