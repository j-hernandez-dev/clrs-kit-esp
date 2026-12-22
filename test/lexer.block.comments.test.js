import test from "node:test";
import assert from "node:assert/strict";

import { tokenize } from "../src/lexer/Lexer.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { LexicalError } from "../src/errors/FrontendErrors.js";

const UNTERMINATED = "Comentario de bloque sin cerrar: falta «*/» después de «/*».";
const STRAY_END = "Cierre de comentario «*/» sin apertura: falta «/*» antes.";

function images(source) {
    return tokenize(source)
        .filter(token => token.tokenType.name !== "NewLine")
        .map(token => token.image);
}

// El AST sin ubicaciones: los comentarios no deben cambiar la estructura.
function structure(source) {
    return JSON.parse(JSON.stringify(parseSource(source).ast, (key, value) =>
        key === "location" ? undefined : value));
}

function lexicalDiagnostics(source) {
    try {
        tokenize(source);
    } catch (error) {
        assert.ok(error instanceof LexicalError);
        return error.diagnostics;
    }
    assert.fail("Se esperaba un error léxico.");
}

test("los comentarios de bloque se descartan en una o varias líneas", () => {
    assert.deepEqual(images("x = 1 /* nota */ + 2"), ["x", "=", "1", "+", "2"]);
    assert.deepEqual(images("/**/x = /***/ 3"), ["x", "=", "3"]);
    assert.deepEqual(images([
        "/*",
        " * Encabezado",
        " * con asteriscos",
        " */",
        "x = 1"
    ].join("\n")), ["x", "=", "1"]);
    assert.deepEqual(images("/* a\r\n b */ y"), ["y"]);
});

test("las líneas posteriores a un comentario de varias líneas conservan su ubicación", () => {
    const [x, , one] = tokenize("/* uno\ndos\n   tres */ x = 1").filter(token => token.tokenType.name !== "NewLine");
    assert.equal(x.image, "x");
    assert.equal(x.startLine, 3);
    assert.equal(x.startColumn, 12);
    assert.equal(one.startLine, 3);

    const tokens = tokenize("/*\n *\n */\nescribir 1");
    const keyword = tokens.find(token => token.image === "escribir");
    assert.equal(keyword.startLine, 4);
    assert.equal(keyword.startColumn, 1);
});

test("las cadenas y los comentarios de línea no abren ni cierran comentarios de bloque", () => {
    const [text] = tokenize('escribir "a /* b */ c"').filter(token => token.tokenType.name === "StringLiteral" ||
        token.image.startsWith('"'));
    assert.equal(text.image, '"a /* b */ c"');
    assert.deepEqual(images("x = 1 // fin */ sin efecto"), ["x", "=", "1"]);
    assert.deepEqual(images("x = 1 // abre /* sin efecto\ny = 2"), ["x", "=", "1", "y", "=", "2"]);
    assert.deepEqual(images("/* contiene // y \" sueltos */ z"), ["z"]);
});

test("la división y la multiplicación no cambian", () => {
    assert.deepEqual(images("x = 6 / 2 * 3"), ["x", "=", "6", "/", "2", "*", "3"]);
    assert.deepEqual(images("x = a/b*c"), ["x", "=", "a", "/", "b", "*", "c"]);
    assert.deepEqual(images("x = 10 / /* d */ 2 * /* m */ 3"), ["x", "=", "10", "/", "2", "*", "3"]);
});

test("un programa con comentarios de bloque tiene la misma estructura que sin ellos", () => {
    const plain = [
        "incluir \"clrs.lib.std\"",
        "SUMA(A[])",
        "    s = 0",
        "    para i = 0 hasta Longitud(A) - 1",
        "        s = s + A[i] * 2 / 2",
        "    retornar s",
        "",
        "Principal()",
        "    escribir SUMA([1, 2, 3])"
    ].join("\n");
    const commented = [
        "/*",
        " * Suma los elementos de A.",
        " */",
        "incluir \"clrs.lib.std\" /* antes de la firma */",
        "SUMA(A[]) /* firma */",
        "    s = 0",
        "    /* comentario en el cuerpo */",
        "    para i = 0 hasta Longitud(A) - 1",
        "        /* comentario",
        "al inicio de la línea */",
        "        s = s + A[i] /* a */ * 2 /* b */ / 2",
        "    retornar s",
        "",
        "Principal()",
        "/* entre la firma y el cuerpo */",
        "    escribir SUMA([1, 2, 3]) /* fin */"
    ].join("\n");

    assert.deepEqual(structure(commented), structure(plain));
    assert.equal(new LanguageDiagnosticsService().analyze(commented).ok, true);
});

test("un comentario de bloque sin cerrar se informa en su apertura", () => {
    assert.deepEqual(lexicalDiagnostics("x = 1 /* sin cerrar\ny = 2"), [{
        message: UNTERMINATED,
        location: { startLine: 1, startColumn: 7, endLine: 1, endColumn: 8 }
    }]);
    // «/*/» no se cierra: el asterisco no puede pertenecer a ambos delimitadores.
    assert.equal(lexicalDiagnostics("/*/ x")[0].message, UNTERMINATED);

    const [diagnostic] = new LanguageDiagnosticsService().diagnose("Principal()\n    escribir 1\n    /* falta cerrar");
    assert.equal(diagnostic.code, "CLRS_LEXICAL_ERROR");
    assert.equal(diagnostic.phase, "lexer");
    assert.equal(diagnostic.message, UNTERMINATED);
    assert.deepEqual(diagnostic.location, { startLine: 3, startColumn: 5, endLine: 3, endColumn: 6 });
});

test("un cierre sin apertura es un error y los comentarios no se anidan", () => {
    assert.deepEqual(lexicalDiagnostics("x = 2 */ 3"), [{
        message: STRAY_END,
        location: { startLine: 1, startColumn: 7, endLine: 1, endColumn: 8 }
    }]);
    // El primer cierre termina el comentario; el segundo queda suelto.
    assert.deepEqual(lexicalDiagnostics("x = 1 /* a /* b */ c */").map(item => [item.message, item.location.startColumn]),
        [[STRAY_END, 22]]);
});

test("los errores léxicos se ordenan por posición", () => {
    assert.deepEqual(lexicalDiagnostics("a = @\n  */\n /* abre").map(item => [item.location.startLine, item.message]), [
        [1, "Carácter no reconocido: «@»."],
        [2, STRAY_END],
        [3, UNTERMINATED]
    ]);
});
