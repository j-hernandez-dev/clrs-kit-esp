import test from "node:test";
import assert from "node:assert/strict";

import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { SemanticCallDiagnosticsService } from "../src/language/diagnostics/SemanticCallDiagnosticsService.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { readRequirementComments } from "../src/requirements/RequirementCommentReader.js";
import {
    casesFunctionOf, describeTestName, isCasesFunction, isTestFile, isTestFunction, testFunctionOf
} from "../src/standard-library/testing/TestConventions.js";
import {
    getTestTagCompletions, getTestTagHover, getTestTagTokens, readTestProgram, TestDiagnosticsService
} from "../src/testing/index.js";
import { CLRSTestTagProvider, TEST_TAG_TRIGGER_CHARACTERS } from "../extension/providers/TestTagProvider.js";

/**
 * Qué es una prueba, de dónde salen sus datos y sus etiquetas, y los avisos de
 * lo que no se ejecutaría como se espera. Nada de esto ejecuta el programa.
 */

const TST = "incluir \"clrs.lib.tst\"\n";
const TEST_PATH = "/p/orden.prueba.clrs";

const read = sourceCode => readTestProgram({ ast: parseSource(sourceCode).ast, sourceCode });

function analyze(sourceCode, { sourcePath = TEST_PATH, files = {} } = {}) {
    const analysis = new LanguageDiagnosticsService({ sourceResolver: new MemorySourceResolver(files) })
        .analyze(sourceCode, { sourcePath });

    assert.deepEqual(analysis.diagnostics, []);

    return { ...analysis, ast: analysis.frontend.ast, sourceCode, sourcePath };
}

/** Los avisos, como «código línea:columna», sin el prefijo común. */
const codes = (sourceCode, options) => new TestDiagnosticsService().diagnose(analyze(sourceCode, options))
    .map(({ code, location }) => `${code.replace("CLRS_TEST_", "")} ${location.startLine}:${location.startColumn}`);
const messages = (sourceCode, options) =>
    new TestDiagnosticsService().diagnose(analyze(sourceCode, options)).map(({ message }) => message);

// Convenciones ---------------------------------------------------------------------------

test("el nombre decide qué es un archivo de pruebas, una prueba y sus casos", () => {
    assert.deepEqual(["orden.prueba.clrs", "C:\\p\\a.prueba.clrs", "orden.clrs", "prueba.clrs", "a.prueba.clrs.txt", null, undefined]
        .map(isTestFile), [true, true, false, false, false, false, false]);
    assert.deepEqual(["ProbarOrden", "Probar2", "Probar", "Probarla", "probarOrden", "Probar_orden", "Orden"].map(isTestFunction),
        [true, true, false, false, false, false, false]);
    assert.deepEqual(["CasosOrden", "Casos1", "Casos", "Casosa"].map(isCasesFunction), [true, true, false, false]);
    assert.equal(casesFunctionOf("ProbarOrden"), "CasosOrden");
    assert.equal(testFunctionOf("CasosOrden"), "ProbarOrden");
});

test("una prueba se lee como una frase", () => {
    for (const [name, title] of [
        ["ProbarConRepetidos", "Con repetidos"], ["ProbarOrdenar", "Ordenar"], ["Probar2Numeros", "2 numeros"],
        ["ProbarLeerCSV", "Leer CSV"], ["ProbarCSVVacio", "CSV vacio"], ["ProbarMenorOIgual", "Menor o igual"],
        ["ProbarArregloA", "Arreglo A"], ["ProbarA", "A"], ["ProbarSuma_deDos", "Suma de dos"]
    ]) {
        assert.equal(describeTestName(name), title);
    }
});

// Lectura --------------------------------------------------------------------------------

test("se leen las pruebas de un archivo con sus datos, sus etiquetas y su posición", () => {
    const { tests, cases, tagProblems } = read([
        "/* @etiquetas humo, Integración */", "ProbarTodo()", "    x = 1", "",
        "CasosOrdenar()", "    retornar [[\"vacío\", []]]", "",
        "ProbarOrdenar(caso, A[])", "    x = 1", "", "Ayudar(n)", "    x = n"
    ].join("\n"));

    assert.deepEqual(tests.map(({ name, title, parameters, casesFunction, tags }) => ({ name, title, parameters, casesFunction, tags })), [
        { name: "ProbarTodo", title: "Todo", parameters: [], casesFunction: null, tags: ["humo", "integracion"] },
        { name: "ProbarOrdenar", title: "Ordenar", parameters: ["caso", "A"], casesFunction: "CasosOrdenar", tags: [] }
    ]);
    assert.deepEqual([tests[0].location.startLine, tests[0].location.startColumn], [2, 1]);
    assert.deepEqual(tests[0].nameLocation, { startLine: 2, startColumn: 1, endLine: 2, endColumn: 10 });
    assert.deepEqual(cases.map(({ name, parameters }) => [name, parameters]), [["CasosOrdenar", []]]);
    assert.deepEqual(tagProblems, []);
});

test("las etiquetas son del comentario que precede a la prueba", () => {
    const tagsOf = comment => read(`${comment}\nProbarX()\n    x = 1\n`).tests[0].tags;

    assert.deepEqual(tagsOf("/*\nComprueba el orden.\n@etiquetas humo\n*/"), ["humo"]);
    assert.deepEqual(tagsOf("/**\n * @etiquetas humo,red-local , humo\n */"), ["humo", "red-local"]);
    // Entre el comentario y la prueba puede haber otros.
    assert.deepEqual(tagsOf("/* @etiquetas humo */\n\n// nota\n/* @etiquetas lenta */"), ["humo", "lenta"]);
    assert.deepEqual(tagsOf("/* correo@etiquetas humo */"), []);
    assert.deepEqual(tagsOf("/* @etiquetasx humo */"), []);
    assert.deepEqual(tagsOf(""), []);
});

test("los requisitos y las etiquetas comparten un comentario sin estorbarse", () => {
    for (const lines of [["#verifica RF-001:Aprobada", "@etiquetas humo"], ["@etiquetas humo", "#verifica RF-001"]]) {
        const source = `/*\n${lines.join("\n")}\n*/\nProbarX()\n    x = 1\n`;
        const { links, warnings } = readRequirementComments(source);

        assert.deepEqual([links.map(link => link.id), warnings], [["RF-001"], []]);
        assert.deepEqual([read(source).tests[0].tags, read(source).tagProblems], [["humo"], []]);
    }
});

// Avisos ---------------------------------------------------------------------------------

test("una prueba que no comprueba nada se avisa, aunque lo haga a través de otra función", () => {
    const files = { "/p/apoyo.clrs": `${TST}Revisar(n)\n    RevisarMas(n)\nRevisarMas(n)\n    AfirmarVerdadero(n > 0)\n` };
    const source = body => `${TST}incluir "./apoyo.clrs"\nProbarX()\n    ${body}\n`;

    for (const body of ["AfirmarIgual(1, 1)", "Revisar(1)", "FallarPrueba(\"no\")", "OmitirPrueba(\"no\")", "f = Revisar\n    f(1)",
        "si VERDAD\n        x = [AfirmarError(Revisar, [0])]"]) {
        assert.deepEqual(codes(source(body), { files }), [], body);
    }
    for (const body of ["x = 1", "PrepararEntrada([1])\n    escribir ObtenerSalida()", "ProbarX()"]) {
        assert.deepEqual(codes(source(body), { files }), ["WITHOUT_ASSERTIONS 3:1"], body);
    }
    assert.match(messages(source("x = 1"), { files })[0], /«ProbarX» no comprueba ningún resultado: sólo fallará si se produce un error/u);
});

test("los datos de una prueba parametrizada y la prueba se necesitan", () => {
    const check = "    AfirmarIgual(1, 1)\n";
    const cases = "CasosX()\n    retornar [[\"a\"]]\n";

    assert.deepEqual(codes(`${TST}${cases}ProbarX(caso)\n${check}`), []);
    assert.deepEqual(messages(`${TST}ProbarX(caso)\n${check}`),
        ["«ProbarX» tiene parámetros, y falta la función «CasosX» que retorna sus casos."]);
    assert.deepEqual(messages(`${TST}${cases}ProbarY()\n${check}`),
        ["Ninguna prueba usa estos casos: falta la función «ProbarX»."]);
    assert.deepEqual(messages(`${TST}${cases}ProbarX()\n${check}`),
        ["«ProbarX» no tiene parámetros para recibir estos casos."]);
    assert.deepEqual(messages(`${TST}CasosX(n)\n    retornar [[n]]\nProbarX(caso)\n${check}`),
        ["«CasosX» no puede tener parámetros: se llama sola, antes de la prueba."]);
    // Los casos pueden estar en un archivo incluido.
    assert.deepEqual(codes(`${TST}incluir "./datos.clrs"\nProbarX(caso)\n${check}`, { files: { "/p/datos.clrs": cases } }), []);
});

test("una prueba con sangría de más queda dentro de otra, y se avisa que no se ejecutará", () => {
    const nested = `${TST}ProbarA()\n    AfirmarIgual(1, 1)\n\n    ProbarB()\n        AfirmarIgual(1, 2)\n\n    Ayudar()\n        x = 1\n`;

    assert.deepEqual(read(nested).tests.map(({ name }) => name), ["ProbarA"]);
    assert.deepEqual(codes(nested), ["NESTED 5:5"]);
    assert.deepEqual(messages(nested), ["«ProbarB» no se ejecutará, porque está dentro de «ProbarA». Quítale la sangría."]);
    // Con su sangría correcta, ya es una prueba más.
    assert.deepEqual(codes(`${TST}ProbarA()\n    AfirmarIgual(1, 1)\n\nProbarB()\n    AfirmarIgual(1, 2)\n`), []);
    assert.deepEqual(codes(`${TST}ProbarA(n)\n    AfirmarIgual(1, n)\n\n    CasosA()\n        retornar [[1]]\n`), ["WITHOUT_CASES 2:1", "NESTED 5:5"]);
});

test("un archivo de pruebas sin pruebas, o una prueba en otro archivo, se informa", () => {
    const other = { sourcePath: "/p/orden.clrs" };
    const test = `${TST}\nProbarX()\n    AfirmarIgual(1, 1)\n`;

    assert.deepEqual(codes(`${TST}Ayudar()\n    AfirmarIgual(1, 1)\n`), ["EMPTY_FILE 1:1"]);
    assert.deepEqual(codes(""), ["EMPTY_FILE 1:1"]);
    assert.deepEqual(codes(test), []);
    assert.deepEqual(messages(test, other),
        ["Esta función no se ejecutará como una prueba: su nombre debe terminar en «.prueba.clrs», como «orden.prueba.clrs»."]);
    assert.deepEqual(codes(test, other), ["OUTSIDE_FILE 3:1"]);
    assert.deepEqual(codes(`${TST}Principal()\n    x = 1\n    AfirmarIgual(1, x)\n`, other), ["OUTSIDE_FILE 4:5"]);
    // Las funciones auxiliares van en cualquier archivo.
    assert.deepEqual(codes(`${TST}Revisar(n)\n    AfirmarIgual(1, n)\n`, other), []);
    assert.deepEqual(codes("ProbarConexion()\n    x = 1\n/* @etiquetas */\n", other), []);
    // Un documento sin guardar aún no tiene nombre.
    assert.deepEqual(new TestDiagnosticsService().diagnose({ ...analyze(test), sourcePath: null }), []);
    assert.deepEqual(new TestDiagnosticsService().diagnose({ ok: false }), []);
});

test("las etiquetas mal escritas o sin prueba se avisan en su lugar", () => {
    const check = "ProbarX()\n    AfirmarIgual(1, 1)\n";
    const only = comment => codes(`${TST}${comment}\n${check}`);

    assert.deepEqual(only("/* @etiqueta humo */"), ["TAGS 2:4"]);
    assert.deepEqual(only("/* @etiquetas */"), ["TAGS 2:4"]);
    assert.deepEqual(only("/* @etiquetas humo, de red */"), ["TAGS 2:21"]);
    assert.deepEqual(only("// @etiquetas humo"), ["TAGS 2:1"]);
    assert.deepEqual(codes(`${TST}${check}/* @etiquetas humo */\n`), ["TAGS 4:4"]);
    assert.deepEqual(codes(`${TST}/* @etiquetas humo */\nAyudar()\n    x = 1\n${check}`), ["TAGS 2:4"]);
    assert.match(messages(`${TST}/* @etiquetas de red */\n${check}`)[0], /«de red» no es una etiqueta: es una sola palabra/u);
});

test("una prueba no se marca como función sin usar", () => {
    const source = `${TST}CasosX()\n    retornar [[1]]\nProbarX(n)\n    Usada(n)\nUsada(n)\n    AfirmarIgual(1, n)\nLibre()\n    x = 1\nPrincipal()\n    x = 1\n`;
    const unused = sourcePath => new SemanticCallDiagnosticsService().diagnose(analyze(source, { sourcePath }))
        .filter(({ code }) => code === "CLRS_UNUSED_FUNCTION")
        .map(({ data }) => data.functionName);

    assert.deepEqual(unused(TEST_PATH), ["Libre"]);
    assert.deepEqual(unused("/p/orden.clrs"), ["CasosX", "ProbarX", "Usada", "Libre"]);
});

// Editor ---------------------------------------------------------------------------------

/** Las sugerencias donde está `|`. */
function suggest(marked, sourcePath = TEST_PATH) {
    const offset = marked.indexOf("|");

    return getTestTagCompletions({ sourceCode: marked.replace("|", ""), sourcePath }, offset);
}
const labels = (marked, sourcePath) => suggest(marked, sourcePath).map(item => item.label);

test("en un comentario se sugieren la marca y las etiquetas que ya usa el archivo", () => {
    assert.deepEqual(labels("/* @|"), ["@etiquetas"]);
    assert.deepEqual(labels("/**\n * Nota.\n * @eti|\n */"), ["@etiquetas"]);
    // Son palabras libres: sólo se proponen las que ya usa otra prueba del archivo.
    const used = "/* @etiquetas lenta, examen */\nx = 1\n/* @etiquetas Red, lenta */\nx = 1\n";
    assert.deepEqual(labels("/* @etiquetas |*/"), []);
    assert.deepEqual(labels(`${used}/* @etiquetas |*/`), ["lenta", "examen", "red"]);
    assert.deepEqual(labels(`${used}/* @etiquetas Lenta, |*/`), ["examen", "red"]);

    const marked = `${used}/* @etiquetas le|*/`;
    assert.deepEqual([suggest(marked)[0].startOffset, suggest(marked)[0].endOffset], [marked.length - 5, marked.length - 3]);

    for (const marked of ["@|", "/* a@|", "/* @otra|", "/* @etiquetas de |*/", "/* a */ @|", "// @|", "/* nota | */"]) {
        assert.deepEqual(labels(marked), [], marked);
    }
    // En otros archivos, `@` no significa nada, salvo que incluyan la biblioteca.
    assert.deepEqual(labels("/* @|", "/p/orden.clrs"), []);
    assert.deepEqual(labels(`${TST}/* @|`, null), ["@etiquetas"]);
});

test("las etiquetas se colorean y se explican", () => {
    const source = "/* @etiquetas humo, lenta */\nProbarX()\n    x = 1\n";

    assert.deepEqual(getTestTagTokens(source).map(({ type, location }) => [type, location.startColumn, location.endColumn]), [
        ["keyword", 4, 13], ["enumMember", 15, 18], ["operator", 19, 19], ["enumMember", 21, 25]
    ]);
    assert.deepEqual(getTestTagTokens("/* nota */ x = 1"), []);
    assert.match(getTestTagHover(source, { line: 1, column: 5 }).documentation, /separadas por comas/u);
    assert.equal(getTestTagHover(source, { line: 1, column: 16 }), null);
    assert.equal(getTestTagHover(source, { line: 2, column: 1 }), null);
});

test("el adaptador entrega las sugerencias y la ayuda a VS Code", () => {
    const errors = [];
    const vscodeApi = {
        MarkdownString: class { constructor(value) { this.value = value; } },
        CompletionItem: class { constructor(label, kind) { Object.assign(this, { label, kind }); } },
        CompletionItemKind: { Keyword: 1, Value: 3 },
        Hover: class { constructor(contents, range) { Object.assign(this, { contents, range }); } },
        Range: class { constructor(...values) { this.values = values; } }
    };
    const provider = new CLRSTestTagProvider({ vscodeApi, languageId: "clrs-es", developerLogger: { error: text => errors.push(text) } });
    const open = (text, options = {}) => ({
        languageId: "clrs-es", uri: { scheme: "file", fsPath: TEST_PATH }, getText: () => text, lineCount: 1,
        lineAt: () => ({ text }), offsetAt: ({ character }) => character, positionAt: character => ({ line: 0, character }), ...options
    });

    const [mark] = provider.provideCompletionItems(open("/* @"), { line: 0, character: 4 });
    assert.deepEqual([mark.label, mark.insertText, mark.range.values], ["@etiquetas", "@etiquetas", [0, 3, 0, 4]]);
    // Al aceptarla, el espacio abre la lista de etiquetas.
    assert.deepEqual(mark.command.arguments, [{ text: " " }]);
    assert.ok(TEST_TAG_TRIGGER_CHARACTERS.includes(" "));

    const written = "/* @etiquetas humo */\n/* @etiquetas ";
    const tags = open(written, { offsetAt: () => written.length });
    const [tag] = provider.provideCompletionItems(tags, { line: 1, character: 14 });
    assert.deepEqual([tag.label, tag.command], ["humo", undefined]);
    assert.match(provider.provideHover(tags, { line: 0, character: 5 }).contents.value, /^\*\*@etiquetas\*\*\n\n/u);
    assert.equal(provider.provideHover(tags, { line: 0, character: 1 }), null);
    assert.deepEqual(provider.provideCompletionItems(open("/* @", { languageId: "javascript" }), { line: 0, character: 4 }), []);
    assert.deepEqual(provider.provideCompletionItems(open("", { getText() { throw new Error("cerrado"); } }), { line: 0, character: 0 }), []);
    assert.equal(errors.length, 1);
});
