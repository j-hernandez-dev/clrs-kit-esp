import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { LIBRARY_MODULE_NAMES, libraryModuleOf } from "../src/standard-library/LibraryNames.js";
import { CLRS_CLI_PROGRAM_SOURCE, CLRS_GUI_PROGRAM_SOURCE } from "../extension/getting-started/CLRSExampleProject.js";
import { parseSource } from "./support/ProgramReader.js";
import { runProgram } from "./support/SdkPrograms.js";

/**
 * Los ejemplos que alguien puede copiar (README, plantillas, instrucciones de
 * Copilot y fragmentos) incluyen las bibliotecas que usan, y solo esas.
 */

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const README = read("README.md");
const COPILOT = read("copilot/clrs.instructions.md");

// El ejemplo del README está dentro de una lista, con sangría.
const [README_PROGRAM] = [...README.matchAll(/^( *)```clrs-es\n([^]*?)\n\1```$/gmu)]
    .map(([, indent, source]) => source.replace(new RegExp(`^${indent}`, "gmu"), ""));

function examples(text, language) {
    return [...text.matchAll(new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\\n\`\`\``, "gu"))].map(match => match[1]);
}

const TEXTS_AND_COMMENTS = /"(?:\\.|[^"\\])*"|\/\/.*|\/\*[\s\S]*?\*\//gu;

/** Bibliotecas que incluye un ejemplo y bibliotecas de las funciones que usa. */
function librariesOf(source) {
    return {
        included: parseSource(source).ast.includes.map(node => node.path.value).filter(path => path.startsWith("clrs.lib.")),
        used: LIBRARY_MODULE_NAMES.filter(library =>
            source.replace(TEXTS_AND_COMMENTS, "").split(/[^\p{L}\p{N}_]+/u).some(word => libraryModuleOf(word) === library))
    };
}

test("cada ejemplo publicado incluye las bibliotecas que usa", () => {
    const published = [
        README_PROGRAM,
        ...examples(COPILOT, "clrs"),
        CLRS_CLI_PROGRAM_SOURCE,
        CLRS_GUI_PROGRAM_SOURCE
    ];
    let withLibrary = 0;

    for (const source of published) {
        const { included, used } = librariesOf(source);

        // Una cabecera sola muestra cómo se escribe la línea.
        if (parseSource(source).ast.statements.length > 0) {
            assert.deepEqual([...included].sort(), [...used].sort(), source);
        }
        withLibrary += Number(used.length > 0);
    }
    assert.ok(withLibrary >= 10, `solo ${withLibrary} ejemplos usan bibliotecas`);
});

test("el programa del README escribe lo que dice", async () => {
    const [, written] = /La terminal muestra `([^`]+)`/u.exec(README);

    assert.deepEqual((await runProgram(README_PROGRAM)).output, [written]);
});

test("el README nombra los comandos como están en la paleta", () => {
    const { contributes } = JSON.parse(read("package.json"));
    const titles = new Set(contributes.commands.map(({ title }) => title));
    const [, table] = /^## ⌨️ Comandos\n([^]*?)^## /mu.exec(README);
    const named = [...table.matchAll(/^\| ([^|]+) \|/gmu)].map(([, name]) => name).slice(1);

    assert.deepEqual(new Set(named), titles);
    assert.match(table, /empiezan por \*\*CLRS:\*\*/u);
    assert.ok(contributes.commands.every(({ category, title }) => category === "CLRS" && !title.startsWith("CLRS:")));
});

test("el README dice qué comandos hay en cada botón del editor", () => {
    const { contributes: { commands, menus, submenus } } = JSON.parse(read("package.json"));
    const titles = new Map(commands.map(({ command, title }) => [command, title]));
    const [, table] = /^## 🔘 Botones del editor\n([^]*?)^## /mu.exec(README);
    const rows = [...table.matchAll(/^\| \*\*([^|]+)\*\* \| ([^|]+) \|$/gmu)].map(([, button, list]) => [button, list.split(/, | y (?=\p{Lu})/u)]);

    assert.deepEqual(rows, menus["editor/title"].map(({ submenu }) => [
        submenus.find(({ id }) => id === submenu).label, menus[submenu].map(({ command }) => titles.get(command))
    ]));
});

test("las instrucciones de Copilot nombran las bibliotecas que existen", () => {
    for (const library of LIBRARY_MODULE_NAMES) {
        assert.ok(COPILOT.includes(`Requiere \`incluir "${library}"\`.`), library);
    }
});

test("un fragmento escribe la inclusión de cada biblioteca", () => {
    const core = JSON.parse(read("extension/snippets/clrs-core.code-snippets"));
    const { prefix, body } = core["Incluir Biblioteca"];
    const [, options] = /^incluir "\$\{1\|([^|]+)\|\}"$/u.exec(body.join("\n"));

    assert.equal(prefix, "incluirbiblioteca");
    assert.deepEqual(options.split(","), [...LIBRARY_MODULE_NAMES]);
});
