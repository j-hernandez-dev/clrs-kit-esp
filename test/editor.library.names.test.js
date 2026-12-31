import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { listLibraryFunctions } from "../src/standard-library/LibraryFunctions.js";
import {
    ENTRY_FUNCTION_NAME, GuiFunctionName, LibraryModule, MemoryFunctionName, MemoryTypeName, StandardFunctionName, TestingFunctionName
} from "../src/standard-library/LibraryNames.js";
import { CLRS_CLI_PROGRAM_SOURCE, CLRS_GUI_PROGRAM_SOURCE } from "../extension/getting-started/CLRSExampleProject.js";
import { parseSource } from "./support/ProgramReader.js";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const json = file => JSON.parse(read(file));
const STANDARD_SNIPPETS = ["array", "error", "file", "math", "string", "type"]
    .map(name => `extension/snippets/clrs-${name}.code-snippets`);
const OLD_NAMES = /\b(?:PRINCIPAL|LONG|SUBCAD|CAR_EN|ES_NUM|A_CAD|VENTANA|ESTABLECER|OBTENER|CONECTAR)\b/u;

test("cada función estándar y gráfica tiene un fragmento con su nombre y sus parámetros", () => {
    for (const [library, files, prefix] of [
        [LibraryModule.STANDARD, STANDARD_SNIPPETS, ""], [LibraryModule.GUI, ["extension/snippets/clrs-gui.code-snippets"], "gui"]
    ]) {
        const snippets = Object.assign({}, ...files.map(json));
        const functions = listLibraryFunctions(library);

        assert.deepEqual(Object.keys(snippets).sort(), functions.map(({ name }) => name).sort());
        for (const { name, parameters } of functions) {
            const { body, description, prefix: written } = snippets[name];

            assert.equal(written, prefix + name);
            assert.equal(body[0], `${name}(${parameters.map((parameter, index) => `\${${index + 1}:${parameter}}`).join(", ")})`, name);
            assert.ok(description.length > 0, name);
        }
    }
    assert.match(json("extension/snippets/clrs-gui.code-snippets").EstablecerTema.description, /Recibe nombre: "sistema", "claro", "oscuro"/u);

    const contributed = json("package.json").contributes.snippets.map(({ path }) => path);

    for (const file of [...STANDARD_SNIPPETS, "extension/snippets/clrs-gui.code-snippets"]) { assert.ok(contributed.includes(`./${file}`), file); }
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
