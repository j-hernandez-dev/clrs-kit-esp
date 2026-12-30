import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CLRS_STANDARD_LIBRARY_HELP } from "../src/standard-library/StandardLibraryHelpCatalog.js";
import { CLRS_STANDARD_LIBRARY } from "../src/standard-library/StandardLibraryCatalog.js";
import {
    AddedGuiFunctionName, ENTRY_FUNCTION_NAME, GuiFunctionName, MemoryFunctionName, MemoryTypeName, StandardFunctionName, TestingFunctionName
} from "../src/standard-library/LibraryNames.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { CLRS_CLI_PROGRAM_SOURCE, CLRS_GUI_PROGRAM_SOURCE } from "../extension/getting-started/CLRSExampleProject.js";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const json = file => JSON.parse(read(file));
const STANDARD_SNIPPETS = ["array", "error", "file", "math", "string", "type"]
    .map(name => `extension/snippets/clrs-${name}.code-snippets`);
const OLD_NAMES = /\b(?:PRINCIPAL|LONG|SUBCAD|CAR_EN|ES_NUM|A_CAD|VENTANA|ESTABLECER|OBTENER|CONECTAR)\b/u;

test("cada función estándar tiene un fragmento con su nombre y sus parámetros", () => {
    const snippets = Object.assign({}, ...STANDARD_SNIPPETS.map(json));

    assert.deepEqual(Object.keys(snippets).sort(), Object.keys(CLRS_STANDARD_LIBRARY).sort());
    for (const [name, snippet] of Object.entries(snippets)) {
        const parameters = CLRS_STANDARD_LIBRARY_HELP[name].parameters;
        const body = name + "(" + parameters.map((parameter, index) => "${" + (index + 1) + ":" + parameter + "}").join(", ") + ")";

        assert.equal(snippet.prefix, name);
        assert.equal(snippet.body[0], body, name);
        assert.ok(snippet.description.length > 0, name);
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
    // CLRS SDK tiene cuatro componentes más que la 3.0.0, y sus temas no tienen modo.
    assert.deepEqual(listed(gui), [...Object.values(GuiFunctionName), ...Object.values(AddedGuiFunctionName)]
        .filter(name => ![GuiFunctionName.SET_THEME_MODE, GuiFunctionName.GET_THEME_MODE].includes(name)).sort());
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
