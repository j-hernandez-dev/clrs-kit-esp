import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
    ENTRY_FUNCTION_NAME,
    GuiFunctionName,
    MemoryFunctionName,
    MemoryTypeName,
    StandardFunctionName,
    TestingFunctionName,
    isLengthSymbol,
    lengthSymbol,
    lengthSymbolTarget
} from "../src/standard-library/LibraryNames.js";
import { CLRS_STANDARD_LIBRARY } from "../src/standard-library/StandardLibraryCatalog.js";
import { CLRS_STANDARD_LIBRARY_HELP, LIBRARY_MODULE_HELP } from "../src/standard-library/StandardLibraryHelpCatalog.js";
import { GUI_FUNCTION_DEFINITIONS } from "../src/standard-library/gui/GuiFunctionCatalog.js";
import { MEMORY_FUNCTION_DEFINITIONS, MEMORY_TYPE_HELP } from "../src/standard-library/memory/MemoryCatalog.js";
import { TESTING_FUNCTION_DEFINITIONS } from "../src/standard-library/testing/TestingFunctionCatalog.js";
import { buildStandardFunctions } from "../src/compiler/runtime/source/StandardFunctionsSource.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const sorted = values => [...values].sort();

test("los catálogos usan exactamente los nombres del módulo central", () => {
    assert.deepEqual(sorted(Object.keys(CLRS_STANDARD_LIBRARY)), sorted(Object.values(StandardFunctionName)));
    assert.deepEqual(sorted(Object.keys(GUI_FUNCTION_DEFINITIONS)), sorted(Object.values(GuiFunctionName)));
    assert.deepEqual(sorted(Object.keys(TESTING_FUNCTION_DEFINITIONS)), sorted(Object.values(TestingFunctionName)));
    assert.deepEqual(sorted(Object.keys(MEMORY_FUNCTION_DEFINITIONS)), sorted(Object.values(MemoryFunctionName)));
    assert.deepEqual(sorted(Object.keys(MEMORY_TYPE_HELP)), sorted(Object.values(MemoryTypeName)));
    const { source } = buildStandardFunctions();
    for (const name of Object.values(StandardFunctionName)) {
        assert.ok(CLRS_STANDARD_LIBRARY_HELP[name], `Falta la ayuda de ${name}.`);
        assert.match(source, new RegExp(`(?:async )?function ${name}\\(`, "u"), `Falta el runtime de ${name}.`);
    }

    const all = [...Object.values(StandardFunctionName), ...Object.values(GuiFunctionName), ...Object.values(TestingFunctionName),
        ...Object.values(MemoryFunctionName), ...Object.values(MemoryTypeName), ENTRY_FUNCTION_NAME];
    assert.equal(new Set(all).size, all.length, "Un nombre público no puede repetirse.");
    for (const name of all) {
        assert.match(name, /^[A-Za-z_][A-Za-z0-9_]*$/u, `${name} debe ser un identificador CLRS.`);
    }
});

test("la ayuda de todas las bibliotecas habla sólo de CLRS", () => {
    // Los equivalentes en otros lenguajes están en la documentación.
    const LANGUAGE = /(?<![\p{L}\p{N}_])(?:C|C\+\+|Rust|Go|Java|JavaScript|Python|Pascal|malloc|calloc|struct)(?![\p{L}\p{N}_])/u;
    const folder = path.join(root, "extension/snippets");
    const snippets = readdirSync(folder).flatMap(file => Object.entries(JSON.parse(readFileSync(path.join(folder, file), "utf8"))));
    const texts = [
        ...Object.entries({ ...CLRS_STANDARD_LIBRARY_HELP, ...MEMORY_TYPE_HELP, ...LIBRARY_MODULE_HELP }).map(([name, help]) => [name, JSON.stringify(help)]),
        ...snippets.map(([name, { description }]) => [name, String(description)])
    ];

    for (const { library, names } of [
        { library: "estándar", names: StandardFunctionName }, { library: "gráfica", names: GuiFunctionName },
        { library: "pruebas", names: TestingFunctionName }, { library: "memoria", names: { ...MemoryFunctionName, ...MemoryTypeName } }
    ]) {
        assert.ok(Object.values(names).every(name => texts.some(([known]) => known === name)), `falta la ayuda de la biblioteca: ${library}`);
    }
    assert.deepEqual(texts.filter(([, text]) => LANGUAGE.test(text)), []);
});

test("el símbolo de longitud tiene la forma de su llamada", () => {
    const symbol = lengthSymbol("A");

    assert.equal(symbol, `${StandardFunctionName.LENGTH}(A)`);
    assert.equal(isLengthSymbol(symbol), true);
    assert.equal(lengthSymbolTarget(symbol), "A");
    assert.equal(lengthSymbolTarget(lengthSymbol("M[i]")), "M[i]");
    assert.equal(isLengthSymbol("A"), false);
    assert.equal(lengthSymbolTarget("A"), null);
    assert.equal(lengthSymbolTarget(`${StandardFunctionName.LENGTH}(A`), null);
});

// El contenido escrito en CLRS (lecciones, plantillas y ejemplos) se migra
// aparte; el código del producto sólo debe nombrar la biblioteca mediante
// LibraryNames.js para que un cambio de convención no deje restos.
const CONTENT = [
    /CatalogData\.js$/u,
    /^extension[\\/]getting-started[\\/]/u,
    /^src[\\/]compiler[\\/]test[\\/]/u,
    /^src[\\/]standard-library[\\/]LibraryNames\.js$/u
];

// Palabras de la interfaz que coinciden con un nombre de la biblioteca en
// PascalCase pero no lo nombran: la etiqueta «Entrada» de un formulario.
const INTERFACE_LABELS = new Map([
    ["frontend/src/editor/DiagramInsertionEditorModel.js", ["Entrada"]],
    // Aquí «Menu» es la clave interna de un tipo de componente, que no cambia con el nombre público.
    ["src/standard-library/gui/GuiAddedComponents.js", ["Menu"]],
    ["src/standard-library/gui/GuiComponentCatalog.js", ["Menu"]],
    ["src/standard-library/gui/GuiFunctionCatalog.js", ["Menu"]]
]);

function sourceFiles(directory) {
    return readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap(entry => {
        const relative = path.join(directory, entry.name);
        if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === "dist" ? [] : sourceFiles(relative);
        return /\.(?:m?js|jsx)$/u.test(entry.name) ? [relative] : [];
    });
}

test("el código del producto no escribe nombres públicos de la biblioteca entre comillas", () => {
    const names = [...Object.values(StandardFunctionName), ...Object.values(GuiFunctionName), ...Object.values(TestingFunctionName),
        ...Object.values(MemoryFunctionName), ...Object.values(MemoryTypeName), ENTRY_FUNCTION_NAME];
    const literal = new RegExp(`(["'\`])(${names.join("|")})\\1`, "u");
    const offenders = [];

    for (const file of ["src", "extension", "frontend/src"].flatMap(sourceFiles)) {
        if (CONTENT.some(pattern => pattern.test(file))) continue;
        const labels = INTERFACE_LABELS.get(file.replaceAll("\\", "/")) ?? [];
        readFileSync(path.join(root, file), "utf8").split(/\r?\n/u).forEach((line, index) => {
            const match = literal.exec(line);
            if (match && !labels.includes(match[2]) && !/^\s*(?:\/\/|\*|\/\*)/u.test(line)) {
                offenders.push(`${file}:${index + 1}`);
            }
        });
    }

    assert.deepEqual(offenders, []);
});
