import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const configuration = read("extension/language-config/language-configuration.json");
const grammar = read("extension/syntaxes/clrs.tmLanguage.json");

/**
 * Evalúa las reglas como `OnEnterSupport` de VS Code: gana la primera regla
 * cuyas expresiones coinciden con el texto antes del cursor y con la línea
 * anterior. La línea nueva recibe la sangría actual, menos `removeText`,
 * seguida de `appendText`. Sin regla, conserva la sangría.
 */
function pressEnter(lines) {
    const current = lines.at(-1);
    const previous = lines.at(-2) ?? "";
    const rule = configuration.onEnterRules.find(candidate =>
        new RegExp(candidate.beforeText).test(current) &&
        (candidate.previousLineText == null || new RegExp(candidate.previousLineText).test(previous)));
    let indentation = /^[ \t]*/u.exec(current)[0];

    if (rule?.action.removeText) {
        indentation = indentation.slice(0, indentation.length - rule.action.removeText);
    }

    assert.notEqual(rule?.action.indentAction, "indent");
    return [...lines, indentation + (rule?.action.appendText ?? "")];
}

function type(lines, text) {
    return [...lines.slice(0, -1), lines.at(-1) + text];
}

test("la configuración declara ambos tipos de comentario", () => {
    assert.deepEqual(configuration.comments, {
        lineComment: "//",
        blockComment: ["/*", "*/"]
    });
});

test("Enter continúa un comentario de bloque con « * » y lo cierra alineado", () => {
    let lines = ["/* nota"];
    lines = pressEnter(lines);
    assert.deepEqual(lines, ["/* nota", " * "]);
    lines = pressEnter(type(lines, "dos"));
    assert.deepEqual(lines, ["/* nota", " * dos", " * "]);
    lines = [...lines.slice(0, -1), " */"];
    lines = pressEnter(lines);
    assert.deepEqual(lines, ["/* nota", " * dos", " */", ""]);

    // Dentro de un bloque conserva la sangría de la apertura.
    assert.deepEqual(pressEnter(["        /*"]), ["        /*", "         * "]);
    assert.deepEqual(pressEnter(["    /**", "     * a", "     */"]).at(-1), "    ");
});

test("Enter no altera código, comentarios cerrados ni comentarios de línea", () => {
    for (const line of [
        "    x = a * b",
        "    escribir 2 *",
        "/* cerrado */",
        "x = 1 /* al final del código",
        "    * texto */"
    ]) {
        const indentation = /^[ \t]*/u.exec(line)[0];
        assert.equal(pressEnter([line]).at(-1), indentation, line);
    }
    assert.equal(pressEnter(["x = 1", " * no es comentario"]).at(-1), " ");
    assert.equal(pressEnter(["    // nota"]).at(-1), "    // ");
});

test("la gramática colorea comentarios de bloque en todo el código", () => {
    const [line, block, stray] = grammar.repository.comments.patterns;

    assert.equal(line.name, "comment.line.double-slash.clrs");
    assert.equal(block.name, "comment.block.clrs");
    assert.equal(block.patterns, undefined, "Un comentario de bloque no contiene otros patrones.");
    assert.ok(new RegExp(block.begin).test("/*"));
    assert.ok(new RegExp(block.end).test("*/"));
    assert.equal(new RegExp(block.end).test("* /"), false);
    assert.equal(stray.name, "invalid.illegal.comment-end.clrs");
    assert.equal(new RegExp(stray.match).exec("a */ b")?.[0], "*/");

    // Los comentarios se reconocen antes que las cadenas y los operadores.
    assert.equal(grammar.patterns[0].include, "#comments");
    const nested = [
        ...grammar.repository.functions.patterns,
        grammar.repository.variables.patterns.find(rule => rule.name === "meta.indexer.clrs")
    ];
    for (const rule of nested) {
        assert.equal(rule.patterns[0].include, "#comments", rule.name);
    }
});
