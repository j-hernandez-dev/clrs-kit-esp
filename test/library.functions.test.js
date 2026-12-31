import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { isReservedWord } from "../src/language/ReservedWords.js";
import { MEMORY_FUNCTIONS } from "../src/standard-library/memory/MemoryCatalog.js";
import { createsGuiComponent, GUI_FUNCTIONS, guiEventConnectionCost, guiPropertyCosts } from "../src/standard-library/gui/GuiCostCatalog.js";
import { listLibraryFunctions } from "../src/standard-library/LibraryFunctions.js";
import {
    GuiFunctionName, LIBRARY_MODULE_NAMES, LibraryModule, libraryModuleOf, MemoryFunctionName, MemoryTypeName, StandardFunctionName, TestingFunctionName
} from "../src/standard-library/LibraryNames.js";
import { CLRS_STANDARD_LIBRARY, StandardLibraryReturnType } from "../src/standard-library/StandardLibraryCatalog.js";
import { TESTING_FUNCTIONS } from "../src/standard-library/testing/TestingFunctionCatalog.js";
import { analyzeFiles, readTree } from "./support/ProgramReader.js";
import { askSdk } from "./support/SdkQuestions.js";

/**
 * Lo que la extensión sabe de las bibliotecas sin preguntar es lo mismo que dice CLRS SDK, que es quien las tiene.
 */

const DOCUMENT = { uri: "file:///p/bibliotecas.clrs" };
const INCLUDES = LIBRARY_MODULE_NAMES.map(library => `incluir "${library}"\n`).join("");
const LANGUAGE = /(?<![\p{L}\p{N}_])(?:C|C\+\+|Rust|Go|Java|JavaScript|Python|Pascal|malloc|calloc|struct)(?![\p{L}\p{N}_])/u;

/** El SDK abre un programa que incluye todas las bibliotecas, y contesta sobre él. */
function ask(method, body, position) {
    return askSdk(method, { textDocument: DOCUMENT, position: { line: LIBRARY_MODULE_NAMES.length, ...position } },
        [["textDocument/didOpen", { textDocument: { ...DOCUMENT, languageId: "clrs", version: 1, text: INCLUDES + body } }]]);
}

const SUGGESTIONS = ask("textDocument/completion", "", { character: 0 });
/** Una firma en una sola línea: en las sugerencias, las largas ocupan varias. */
const joinLines = signature => signature.replace(/\(\n +/u, "(").replace(/,\n +/gu, ", ").replace("\n)", ")").replace(/\n +→/u, " →");
/** Cada función de las bibliotecas: qué es, su firma, lo que devuelve y su ayuda. */
const FUNCTIONS = new Map(SUGGESTIONS
    .map(({ label, documentation }) => {
        const [, written = "", help = ""] = documentation?.value.match(/^```clrs-es\n(.*?)\n```\n\n(.*)$/su) ?? [];
        const [, kind, signature, returned = null] = joinLines(written).match(/^(\p{L}+) (\w+\([^)]*\))(?: → (.*))?$/u) ?? [];
        const [, library] = help.match(/Biblioteca: `(.+)`\.$/u) ?? [];

        return [label, { kind, signature, returned, help, library }];
    })
    .filter(([, { library, signature }]) => library !== undefined && signature !== undefined));
const sorted = values => [...values].sort();
const namesOf = library => [...FUNCTIONS].filter(([, item]) => item.library === library).map(([name]) => name);

test("las funciones de cada biblioteca, sus nombres y sus parámetros son los del SDK", () => {
    for (const [library, names] of [
        [LibraryModule.STANDARD, StandardFunctionName], [LibraryModule.GUI, GuiFunctionName],
        [LibraryModule.TESTING, TestingFunctionName], [LibraryModule.MEMORY, MemoryFunctionName]
    ]) {
        const functions = listLibraryFunctions(library);

        assert.deepEqual(sorted(Object.values(names)), sorted(namesOf(library)), library);
        assert.deepEqual(sorted(functions.map(({ name }) => name)), sorted(namesOf(library)), library);
        for (const { name, parameters } of functions) {
            assert.equal(libraryModuleOf(name), library);
            assert.equal(`${name}(${parameters.join(", ")})`, FUNCTIONS.get(name).signature);
        }
    }
    assert.deepEqual(listLibraryFunctions("clrs.lib.nada"), []);
});

test("los parámetros que se pueden omitir son los que omite el SDK", () => {
    const functions = LIBRARY_MODULE_NAMES.flatMap(listLibraryFunctions);
    /** Las que no admiten esa cantidad de argumentos. */
    const refused = count => {
        const calls = functions.filter(callable => count(callable) >= 0);
        const body = calls.map(callable => `${callable.name}(${Array(count(callable)).fill("0").join(", ")})`).join("\n");

        return analyzeFiles({ "/p/llamadas.clrs": INCLUDES + body }).diagnostics.filter(({ code }) => code === "CLRS_ARGUMENT_COUNT")
            .map(({ location }) => calls[location.startLine - LIBRARY_MODULE_NAMES.length - 1].name);
    };

    assert.deepEqual(refused(({ minimum }) => minimum), []);
    assert.deepEqual(refused(({ parameters }) => parameters.length), []);
    assert.deepEqual(sorted(refused(({ minimum }) => minimum - 1)), sorted(functions.filter(({ minimum }) => minimum > 0).map(({ name }) => name)));
    assert.deepEqual(functions.filter(({ minimum, parameters }) => minimum < parameters.length).map(({ name }) => name),
        [MemoryFunctionName.RESERVE, MemoryFunctionName.RESERVE_ZEROED, MemoryFunctionName.RESERVE_OWNED, MemoryFunctionName.RESERVE_SHARED]);
});

test("las palabras del lenguaje son las que el SDK no admite como nombre", () => {
    const KEYWORD = 14;
    const words = new Set(SUGGESTIONS.filter(({ kind }) => kind === KEYWORD).flatMap(({ label }) => label.split(" ")));
    const names = ["sino", "hasta", "bajahasta", "paso", "incluir", "y", "o", "no", "VERDAD", "FALSO", "NULO", ...words, "este", "pasos", "Si", "verdad", "tipo", "Longitud"];

    assert.ok(words.size > 5);
    for (const name of names) { assert.equal(readTree(`${name} = 1`).ast === null, isReservedWord(name), name); }
});

test("lo que devuelve cada función es lo que dice el SDK", () => {
    const { VOID, NEVER, NUMBER, STRING, BOOLEAN, ARRAY, POINTER, UNKNOWN } = StandardLibraryReturnType;
    const LABELS = {
        [NUMBER]: /^Número$/u, [STRING]: /^Cadena$/u, [BOOLEAN]: /^Lógico$/u, [ARRAY]: /^Arreglo$/u, [POINTER]: /^Puntero(?: o NULO)?$/u,
        [UNKNOWN]: /^(?:Valor|Cadena o NULO)$/u
    };
    const catalog = { ...CLRS_STANDARD_LIBRARY, ...GUI_FUNCTIONS, ...TESTING_FUNCTIONS, ...MEMORY_FUNCTIONS };
    const stopping = askSdk("clrs/catalog", null).libraries.flatMap(({ functions }) => functions).filter(({ neverReturns }) => neverReturns).map(({ name }) => name);

    assert.deepEqual(sorted(Object.keys(catalog)), sorted(FUNCTIONS.keys()));
    assert.deepEqual(sorted(stopping), sorted(Object.keys(catalog).filter(name => catalog[name].returnType === NEVER)));
    for (const [name, { returnType }] of Object.entries(catalog)) {
        const { kind, returned, help } = FUNCTIONS.get(name);

        if ([VOID, NEVER].includes(returnType)) {
            assert.deepEqual([kind, returned, help.includes("Devuelve: ")], ["Procedimiento", null, false], name);
        } else {
            assert.equal(kind, "Función", name);
            assert.match(returned, LABELS[returnType], name);
            assert.ok(help.includes(`\n\nDevuelve: **${returned}**.`), name);
        }
    }
});

test("cada componente tiene el costo de las propiedades que se leen y se escriben en el SDK, y de ninguna más", () => {
    const components = Object.keys(GUI_FUNCTIONS).filter(createsGuiComponent);
    const propertiesOf = component => [...FUNCTIONS.get(component).help.matchAll(/^- \*\*(\w+)\*\*: .* \((R?W?)\)\.$/gmu)].map(([, name, access]) => [name, access]);
    const known = new Set(components.flatMap(component => propertiesOf(component).map(([name]) => name)));

    assert.equal(components.length, 48);
    assert.ok(known.size > 100);
    for (const component of components) {
        const access = new Map(propertiesOf(component));

        for (const property of known) {
            for (const [letter, write] of [["R", false], ["W", true]]) {
                assert.equal(guiPropertyCosts(property, { write, component }).length, access.get(property)?.includes(letter) ? 1 : 0,
                    `${component}.${property}, ${write ? "escribir" : "leer"}`);
            }
        }
    }
});

test("conectarse a un evento que existe tiene costo", () => {
    const events = new Set([...FUNCTIONS.values()].flatMap(({ help }) => [...help.matchAll(/^- \*\*(\w+)\(id/gmu)].map(([, name]) => name)));

    assert.ok(events.size > 20);
    assert.deepEqual([...events].filter(event => guiEventConnectionCost(event).kind === "state").sort(), ["cambio", "expansion_cambiada", "seleccion_cambiada"]);
});

test("la ayuda de las bibliotecas habla sólo de CLRS", () => {
    // Los equivalentes en otros lenguajes están en la documentación.
    const types = Object.values(MemoryTypeName).map(name => [name, ask("textDocument/hover", `x = Tamano(${name})`, { character: 12 }).contents.value]);

    for (const [name, text] of [...types, ...[...FUNCTIONS].map(([name, { help }]) => [name, help])]) {
        assert.ok(text.length > 0, name);
        assert.doesNotMatch(text, LANGUAGE, name);
        // De lo que cuesta habla el informe de complejidad.
        assert.doesNotMatch(text, /costo/iu, name);
    }
});

test("las instrucciones para Copilot tienen las firmas de la biblioteca de pruebas", () => {
    const instructions = readFileSync(new URL("../copilot/clrs.instructions.md", import.meta.url), "utf8");

    for (const name of Object.values(TestingFunctionName)) {
        const { signature } = FUNCTIONS.get(name);

        assert.ok(instructions.includes(`\`${signature}\``), name);
    }
});
