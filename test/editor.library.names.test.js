import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { isReservedWord } from "../src/language/ReservedWords.js";
import { listLibraryFunctions } from "../src/standard-library/LibraryFunctions.js";
import {
    ENTRY_FUNCTION_NAME, GuiFunctionName, LIBRARY_MODULE_NAMES, MemoryFunctionName, MemoryTypeName, StandardFunctionName, TestingFunctionName
} from "../src/standard-library/LibraryNames.js";
import { CLRS_CLI_PROGRAM_SOURCE, CLRS_GUI_PROGRAM_SOURCE } from "../extension/getting-started/CLRSExampleProject.js";
import { parseSource } from "./support/ProgramReader.js";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const json = file => JSON.parse(read(file));
const OLD_NAMES = /\b(?:PRINCIPAL|LONG|SUBCAD|CAR_EN|ES_NUM|A_CAD|VENTANA|ESTABLECER|OBTENER|CONECTAR)\b/u;

test("ningún fragmento repite lo que ya se sugiere: el nombre de una función, que además incluye su biblioteca, o una palabra", () => {
    const contributed = json("package.json").contributes.snippets.map(({ path }) => path.slice(2)).sort();
    const functions = new Set(LIBRARY_MODULE_NAMES.flatMap(listLibraryFunctions).map(({ name }) => name));

    assert.deepEqual(contributed, readdirSync(new URL("../extension/snippets", import.meta.url)).map(file => `extension/snippets/${file}`).sort());
    for (const { prefix, body } of contributed.flatMap(file => Object.values(json(file)))) {
        // Una sola llamada, o una palabra con un hueco detrás.
        const [, called, word] = [body].flat().join("\n").match(/^(?:(\w+)\(.*\)|(\w+)(?: \$\{\d+:\w+\})?)$/u) ?? [];

        assert.equal(functions.has(prefix), false, prefix);
        assert.equal(functions.has(called), false, prefix);
        assert.equal(word !== undefined && isReservedWord(word), false, prefix);
    }
});

test("los fragmentos generales usan Principal y nombres de función en PascalCase", () => {
    const core = json("extension/snippets/clrs-core.code-snippets");

    assert.deepEqual(core["Función Principal"].body, [`${ENTRY_FUNCTION_NAME}()`, "\t${1}"]);
    assert.match(core.Funcion.body[0], /^\$\{1:Nombre\}\(/u);
    assert.match(core["Llamada Funcion"].body[0], /^\$\{1:Nombre\}\(/u);
});

test("la gramática reconoce exactamente la biblioteca", () => {
    const grammar = json("extension/syntaxes/clrs.tmLanguage.json");
    const listed = pattern => pattern.match.match(/\\b\(([^)]*)\)/u)[1].split("|").sort();
    const [gui, standard, testing, memory, types] = grammar.repository.stdlib.patterns;

    assert.deepEqual(listed(standard), Object.values(StandardFunctionName).sort());
    assert.deepEqual(listed(gui), Object.values(GuiFunctionName).sort());
    assert.deepEqual(listed(testing), Object.values(TestingFunctionName).sort());
    assert.deepEqual(listed(memory), Object.values(MemoryFunctionName).sort());
    assert.deepEqual(listed(types), Object.values(MemoryTypeName).sort());
    assert.ok(new RegExp(standard.match, "u").test("Longitud(A)"));
    assert.equal(new RegExp(standard.match, "u").test("LONG(A)"), false);
});

test("las plantillas y las imágenes del recorrido usan la convención actual", () => {
    for (const source of [CLRS_CLI_PROGRAM_SOURCE, CLRS_GUI_PROGRAM_SOURCE]) {
        assert.doesNotThrow(() => parseSource(source));
        assert.match(source, new RegExp(`^${ENTRY_FUNCTION_NAME}\\(\\)$`, "mu"));
        assert.doesNotMatch(source, OLD_NAMES);
    }
    for (const image of ["start-debug.svg", "start-program.svg"]) {
        const svg = read(`extension/images/screenshots/start/${image}`);
        assert.match(svg, new RegExp(`>${ENTRY_FUNCTION_NAME}<`, "u"));
        assert.doesNotMatch(svg, OLD_NAMES);
    }
});
