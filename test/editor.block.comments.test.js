import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { REQUIREMENT_LABELS, RequirementValueForm } from "../src/requirements/RequirementLabels.js";

const read = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const configuration = read("extension/language-config/language-configuration.json");
const grammar = read("extension/syntaxes/clrs.tmLanguage.json");

/**
 * Evalúa las reglas como `OnEnterSupport` de VS Code: gana la primera regla
 * cuyas expresiones coinciden con el texto antes y después del cursor y con la
 * línea anterior. La línea nueva recibe la sangría actual, menos `removeText`,
 * seguida de `appendText`. Sin regla, conserva la sangría.
 */
function pressEnter(lines, after = "") {
    const current = lines.at(-1);
    const previous = lines.at(-2) ?? "";
    const rule = configuration.onEnterRules.find(candidate =>
        new RegExp(candidate.beforeText).test(current) &&
        (candidate.afterText == null || new RegExp(candidate.afterText).test(after)) &&
        (candidate.previousLineText == null || new RegExp(candidate.previousLineText).test(previous)));
    let indentation = /^[ \t]*/u.exec(current)[0];

    if (rule?.action.removeText) {
        indentation = indentation.slice(0, indentation.length - rule.action.removeText);
    }

    if (rule?.action.indent === "indent") {
        indentation += "    ";
    }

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

test("cada regla de Enter tiene la forma que VS Code lee de este archivo", () => {
    // La API usa `indentAction`; con ese nombre, el archivo se ignora sin avisar.
    for (const { action } of configuration.onEnterRules) {
        assert.ok(["none", "indent"].includes(action.indent), JSON.stringify(action));
        assert.deepEqual(Object.keys(action).filter(key => !["indent", "appendText", "removeText"].includes(key)), []);
    }
});

test("Enter continúa un comentario «/**» con « * » y lo cierra alineado", () => {
    let lines = ["/** nota"];
    lines = pressEnter(lines);
    assert.deepEqual(lines, ["/** nota", " * "]);
    lines = pressEnter(type(lines, "dos"));
    assert.deepEqual(lines, ["/** nota", " * dos", " * "]);
    lines = [...lines.slice(0, -1), " */"];
    lines = pressEnter(lines);
    assert.deepEqual(lines, ["/** nota", " * dos", " */", ""]);

    // Dentro de un bloque conserva la sangría de la apertura.
    assert.deepEqual(pressEnter(["        /**"]), ["        /**", "         * "]);
    // Con «/*» el contenido va sin asteriscos.
    assert.deepEqual(pressEnter(["    /*"]), ["    /*", "    "]);
    assert.deepEqual(pressEnter(["    /**", "     * a", "     */"]).at(-1), "    ");
});

test("Enter conserva la sangría interior y entra un nivel tras una marca de requisitos", () => {
    const next = line => pressEnter([" * antes", line]).at(-1);

    assert.equal(next(" *     #version 1.0"), " *     ");
    assert.equal(next(" *         - elemento"), " *         ");
    assert.equal(next(" * #id RF-001"), " * ");
    assert.equal(next(" * #titulo gestion"), " *     ");
    assert.equal(next(" *     #entradas"), " *         ");
    assert.equal(next(" *     #extra Mi atributo"), " *         ");
    assert.equal(next(" *     #extra Ejercicios:"), " *         ");
    assert.equal(next(" * #cabecera Campo:Dato"), " *     ");
    // Con el valor en la misma línea no hace falta entrar.
    assert.equal(next(" *     #extra Costo:Bajo"), " *     ");
    assert.equal(next(" * #descripcion Ordena."), " * ");

    // Sin asteriscos, la sangría propia de la línea ya se conserva.
    assert.equal(pressEnter(["#titulo gestion"]).at(-1), "    ");
    assert.equal(pressEnter(["    #entradas"]).at(-1), "        ");
    assert.equal(pressEnter(["    #version 1.0"]).at(-1), "    ");
    assert.equal(pressEnter(["        texto libre"]).at(-1), "        ");

    const names = configuration.onEnterRules.at(-1).beforeText.match(/#\((descripcion[a-z|]+)\)/u)[1].split("|");
    const expected = [...REQUIREMENT_LABELS]
        .filter(([name, { form }]) => form !== RequirementValueForm.LINE && name !== "extra").map(([name]) => name);
    assert.deepEqual(names.filter(name => !["criterio", "fuente"].includes(name)), expected);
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
    // Sólo continúa un comentario de línea al partirlo.
    assert.equal(pressEnter(["    // nota"]).at(-1), "    ");
    assert.equal(pressEnter(["    // una"], " nota").at(-1), "    // ");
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
