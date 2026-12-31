import assert from "node:assert/strict";
import test from "node:test";

import { findCommentRanges } from "../src/language/SourceComments.js";
import { ENTRY_FUNCTION_NAME, isLibraryType, libraryModuleOf } from "../src/standard-library/LibraryNames.js";
import { createFormattedProgram } from "./support/FormattedPrograms.js";
import { readScopes } from "./support/GrammarScopes.js";
import { programReader } from "./support/ProgramReader.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/** El editor colorea cada pieza como la lee CLRS, esté donde esté. */

const KEYWORDS = /^(?:si|sino|mientras|para|hasta|bajahasta|paso|incluir|retornar|escribir|leer)$/u;
const NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const TOKENS = /\/\*[\s\S]*?\*\/|\/\/.*|"(?:\\.|[^"\\\n])*"|\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|[\p{L}_][\p{L}\p{N}_]*|[=!<>]=|\S/gu;
const PIECES = [
    "si", "sino", "sino si", "mientras", "para", "hasta", "bajahasta", "paso", "retornar", "escribir", "leer", "y", "o", "no", "VERDAD", "FALSO", "NULO",
    "a", "yo", "no_es", "total_2", "Longitud", "Principal", "Doble", "AfirmarIgual", "Reservar", "Entero32", ".clave", ".y", ".Longitud", "0", "12", "3.14", "1e5", "2.5E-3", "7e+2",
    "\"\"", "\"hola\"", "\"C:\\\\\"", "\"dijo \\\"no\\\"\"", "\"a\\nb\\\\n\"", "\"// y /* no */\"", "/* si 1 */", "/* dos\n   líneas */", "// y \"nada\"\n",
    "=", "==", "!=", "<=", ">=", "<", ">", "+", "-", "*", "/", "^", "%", "(", ")", "[", "]", ","
];

/**
 * El nombre que corresponde a una pieza; `next` es la siguiente, para distinguir una llamada.
 * `endsArgument`: después hay una coma o un paréntesis que cierra. `isField`: antes hay un punto.
 */
function expectedScope({ image }, next, { endsArgument, isField }) {
    if (isField) { return next?.image === "(" ? "entity.name.function.member." : "variable.other.property."; }
    if (image === ".") { return "punctuation.accessor."; }
    if (KEYWORDS.test(image)) { return "keyword.control."; }
    if (/^(?:y|o|no)$/u.test(image)) { return "keyword.operator.logical."; }
    if (/^(?:VERDAD|FALSO)$/u.test(image)) { return "constant.language.boolean."; }
    if (image === "NULO") { return "constant.language.null."; }
    if (image.startsWith("\"")) { return "string.quoted.double."; }
    if (/^\d/u.test(image)) { return "constant.numeric."; }
    if (NAME.test(image)) {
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

/** Las palabras que distingue el SDK. */
const WORDS = { number: /^\d/u, string: /^"/u, keyword: NAME, function: NAME };

/** Las piezas de un programa, sin sus comentarios. */
const readTokens = source => [...source.matchAll(TOKENS)].map(({ 0: image, index }) => ({ image, startOffset: index }))
    .filter(({ image }) => !/^\/[/*]/u.test(image));

test("el editor colorea cada pieza como la lee el lenguaje", () => {
    for (let seed = 1; seed <= 1500; seed += 1) {
        const random = createRandom(seed);
        let source = "";

        for (let count = 0; count < 14; count += 1) {
            source += pick(random, PIECES) + pick(random, [" ", " ", "  ", "\n"]);
        }

        assertColors(source, readTokens(source));
    }
});

test("también en programas completos, con toda clase de formato, y el SDK ve las mismas palabras", async () => {
    for (let seed = 1; seed <= 150; seed += 1) {
        const source = createFormattedProgram(seed).replaceAll("\r\n", "\n");
        const tokens = readTokens(source);
        const starts = [0, ...[...source.matchAll(/\n/gu)].map(({ index }) => index + 1)];
        const words = await programReader.readWords(source);

        const placed = new Map(tokens.map(({ image, startOffset }) => [startOffset, image]));

        assertColors(source, tokens);
        for (const [line, column, length, kind] of words) {
            const image = placed.get(starts[line - 1] + column - 1);

            assert.equal(image?.length, length, source);
            assert.match(image, WORDS[kind], source);
        }
        assert.deepEqual(words.filter(([, , , kind]) => kind === "number").length, tokens.filter(({ image }) => /^\d/u.test(image)).length, source);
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

test("la firma que enseña el editor distingue qué es, su nombre, sus parámetros y lo que devuelve", () => {
    /** Cada palabra de una firma y su color. */
    const colors = signature => {
        const scopes = readScopes(signature);

        return [...signature.matchAll(/[\p{L}_][\p{L}\p{N}_]*|→/gu)].map(({ 0: word, index }) => [word, scopes[index].join(" ").replaceAll(".clrs", "")]);
    };
    const [KIND, STRUCTURE, NAME_COLOR, PARAMETER, ARROW, TYPE, NULL] = ["storage.type.function", "entity.name.type.struct", "entity.name.function",
        "variable.parameter", "keyword.operator.arrow", "support.type", "constant.language.null"];

    assert.deepEqual(colors("Función Longitud(estructura) → Número"),
        [["Función", KIND], ["Longitud", NAME_COLOR], ["estructura", PARAMETER], ["→", ARROW], ["Número", TYPE]]);
    assert.deepEqual(colors("Procedimiento Llenar(A[], n)"), [["Procedimiento", KIND], ["Llenar", NAME_COLOR], ["A", PARAMETER], ["n", PARAMETER]]);
    assert.deepEqual(colors("Método Cadena.Constructor(o, Valor, y) → Lógico"), [["Método", KIND], ["Cadena", STRUCTURE], ["Constructor", NAME_COLOR],
        ["o", PARAMETER], ["Valor", PARAMETER], ["y", PARAMETER], ["→", ARROW], ["Lógico", TYPE]]);
    assert.deepEqual(colors("Función F() → Número, Función o NULO").slice(3), [["Número", TYPE], ["Función", TYPE], ["o", ""], ["NULO", NULL]]);
    // En un sitio estrecho ocupa varias líneas.
    assert.deepEqual(colors("Función Reservar(\n    tipo,\n    o[]\n) → Puntero o NULO"), [["Función", KIND], ["Reservar", NAME_COLOR],
        ["tipo", PARAMETER], ["o", PARAMETER], ["→", ARROW], ["Puntero", TYPE], ["o", ""], ["NULO", NULL]]);
    assert.deepEqual(colors("Función Longitud(estructura)\n    → Número").slice(-2), [["→", ARROW], ["Número", TYPE]]);
    // Cada línea es la firma de un método.
    assert.deepEqual(colors("Método A.Ver()\nMétodo B.Ver() → Valor").slice(3), [["Método", KIND], ["B", STRUCTURE], ["Ver", NAME_COLOR], ["→", ARROW], ["Valor", TYPE]]);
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
