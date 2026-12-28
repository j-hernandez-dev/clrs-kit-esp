import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { REQUIREMENT_LABELS, RequirementValueForm } from "../src/requirements/RequirementLabels.js";

const read = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const configuration = read("extension/language-config/language-configuration.json");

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

test("Enter conserva la sangría de un comentario y entra un nivel tras una marca de requisitos", () => {
    for (const line of ["/*", "    /*", "    texto", "    */", "/* nota */"]) {
        assert.equal(pressEnter([line]).at(-1), /^ */u.exec(line)[0], line);
    }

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
        "    texto */"
    ]) {
        const indentation = /^[ \t]*/u.exec(line)[0];
        assert.equal(pressEnter([line]).at(-1), indentation, line);
    }
    // Sólo continúa un comentario de línea al partirlo.
    assert.equal(pressEnter(["    // nota"]).at(-1), "    ");
    assert.equal(pressEnter(["    // una"], " nota").at(-1), "    // ");
});
