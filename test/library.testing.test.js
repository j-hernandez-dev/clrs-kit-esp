import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { SemanticTokenService } from "../src/language/intelligence/SemanticTokenService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { LibraryModule, libraryModuleOf, TestingFunctionName } from "../src/standard-library/LibraryNames.js";
import { getStandardLibraryContract } from "../src/standard-library/StandardLibraryContracts.js";
import { getStandardLibraryHelp } from "../src/standard-library/StandardLibraryHelpCatalog.js";
import { TESTING_FUNCTION_DEFINITIONS } from "../src/standard-library/testing/TestingFunctionCatalog.js";
import { listCallableFunctions } from "../frontend/src/editor/DiagramCallCatalog.js";

/**
 * `clrs.lib.tst` en el lenguaje: se incluye, se resuelve y se documenta como
 * las otras bibliotecas.
 */

const MAIN = "/p/orden.prueba.clrs";
const TST = "incluir \"clrs.lib.tst\"\n";
const FILES = {
    "/p/cuenta.clrs":
        "incluir \"clrs.lib.std\"\nRetirar(saldo, monto)\n    si monto > saldo\n" +
        "        LanzarError(\"Saldo insuficiente\")\n    retornar saldo - monto\n" +
        "Total(A[])\n    t = 0\n    para i = 0 hasta Longitud(A) - 1\n        t = t + A[i]\n    retornar t\n"
};
const PROGRAM = `${TST}incluir "./cuenta.clrs"

ProbarTotal()
    AfirmarIgual(6, Total([1, 2, 3]))

ProbarSaldoInsuficiente()
    mensaje = AfirmarError(Retirar, [100, 500])
    AfirmarContiene("Saldo", mensaje)
`;
const names = Object.values(TestingFunctionName);
const editor = new LanguageIntelligenceService();
const resolver = () => new MemorySourceResolver(FILES);
const analyze = source =>
    new LanguageDiagnosticsService({ sourceResolver: resolver() }).analyze(source, { sourcePath: MAIN });

/** Posición 1-based de `|` en el texto, y el texto sin ella. */
function at(marked) {
    const before = marked.slice(0, marked.indexOf("|")).split("\n");

    return {
        sourceCode: marked.replace("|", ""),
        position: { line: before.length, column: before.at(-1).length + 1 }
    };
}

test("las once funciones son de la biblioteca y tienen firma y ayuda completas", () => {
    assert.equal(names.length, 11);

    for (const name of names) {
        const definition = TESTING_FUNCTION_DEFINITIONS[name];
        const help = getStandardLibraryHelp(name);

        assert.equal(libraryModuleOf(name), LibraryModule.TESTING);
        assert.equal(getStandardLibraryContract(name), definition);
        assert.ok(Object.isFrozen(definition) && Object.isFrozen(help) && Object.isFrozen(help.parameters));
        assert.equal(help.signature, `${name}(${help.parameters.join(", ")})`);
        assert.ok(definition.parameters.every(item => /\.$/u.test(item.description)), name);
        // El README publica las mismas firmas.
        assert.ok(readFileSync(new URL("../README.md", import.meta.url), "utf8").includes(`| \`${help.signature}\` |`), name);
        assert.ok(readFileSync(new URL("../copilot/clrs.instructions.md", import.meta.url), "utf8").includes(`\`${help.signature}\``), name);
    }
});

test("un archivo de pruebas usa la biblioteca y la función que se prueba sin avisos", () => {
    const { ok, diagnostics } = analyze(PROGRAM);

    assert.equal(ok, true);
    assert.deepEqual(diagnostics, []);
});

test("sin incluirla, cada uso es un error que nombra la biblioteca", () => {
    const { diagnostics } = analyze("AfirmarIgual(1, 1)\n");

    assert.deepEqual(diagnostics.map(item => [item.code, item.data]), [[
        "CLRS_LIBRARY_NOT_INCLUDED", { kind: "missing-library", identifier: "AfirmarIgual", library: "clrs.lib.tst" }
    ]]);
    // El nombre queda libre para el programa.
    assert.deepEqual(analyze("AfirmarIgual(a, b)\n    retornar a == b\nescribir AfirmarIgual(1, 1)\n").diagnostics, []);
});

test("el autocompletado las ofrece y, si falta la biblioteca, agrega su línea", () => {
    const find = (marked, name) => editor.getCompletions(at(marked)).find(item => item.label === name);

    for (const name of names) {
        assert.equal(find(`${TST}Principal()\n    |`, name).includeEdit, undefined, name);

        const missing = find("Principal()\n    |", name);
        assert.match(missing.documentation, /^Agrega `incluir "clrs\.lib\.tst"`/u, name);
        assert.equal(missing.library, "clrs.lib.tst");
        assert.ok(missing.includeEdit, name);
    }
});

test("la ayuda describe cada argumento y no declara un costo", () => {
    const { documentation, signature } = editor.getHover(at(`${TST}Principal()\n    Afirmar|Error(f, [])`));

    assert.equal(signature, "AfirmarError(funcion, argumentos)");
    assert.match(documentation, /Devuelve: \*\*Cadena\*\*\.\n\nBiblioteca: `clrs\.lib\.tst`\.$/u);
    assert.doesNotMatch(documentation, /Costo/u);

    const help = editor.getSignatureHelp(at(`${TST}Principal()\n    AfirmarIgual(1, |`));
    assert.equal(help.activeParameter, 1);
    assert.deepEqual(help.parameters.map(item => item.label), ["esperado", "obtenido"]);
    assert.match(help.parameters[0].documentation, /Va primero/u);

    assert.match(editor.getHover(at("incluir \"clrs.lib|.tst\"")).documentation, /^Biblioteca de pruebas/u);
});

test("AfirmarError completa la función sin paréntesis", () => {
    const source = `${TST}Retirar(saldo, monto)\n    retornar saldo - monto\nProbarRetirar()\n    AfirmarError(|`;
    const items = editor.getCompletions(at(source));

    assert.deepEqual(items.map(item => [item.label, item.insertAsReference]), [["ProbarRetirar", true], ["Retirar", true]]);
    // En el segundo argumento se escribe un valor cualquiera.
    assert.ok(editor.getCompletions(at(source.replace("|", "Retirar, |"))).some(item => item.label === "VERDAD"));
    // Una función propia con ese nombre recibe lo que quiera.
    assert.ok(editor.getCompletions(at("AfirmarError(a)\n    retornar a\nx = AfirmarError(|")).some(item => item.label === "VERDAD"));
});

test("se colorean como funciones de biblioteca", () => {
    const tokens = new SemanticTokenService().getDocumentTokens({ sourceCode: PROGRAM, snapshot: analyze(PROGRAM) });
    const token = name => tokens.find(item => item.name === name);

    for (const name of ["AfirmarIgual", "AfirmarError", "AfirmarContiene"]) {
        assert.equal(token(name).type, "function");
        assert.ok(token(name).modifiers.includes("defaultLibrary"), name);
    }
    assert.equal(token("ProbarTotal").modifiers.includes("defaultLibrary"), false);
});

test("el formulario de llamadas del diagrama las ofrece sólo si se incluyen", () => {
    const listed = libraries => listCallableFunctions({ functions: [], libraries })
        .filter(item => item.library === "clrs.lib.tst")
        .map(item => item.name);

    assert.deepEqual(listed(["clrs.lib.tst"]).sort(), [...names].sort());
    assert.deepEqual(listed(["clrs.lib.std"]), []);
});

test("el informe de complejidad dice que no se miden y conserva el de la función probada", () => {
    const report = complexityReportBuilder.build(
        new CompilationService({ sourceResolver: resolver() }).analyzeSource(PROGRAM, MAIN));
    const worst = name => report.functions.find(item => item.name === name).worst;

    assert.equal(worst("Total").conclusion.notation, "Θ(n)");
    assert.equal(worst("ProbarTotal").status, "unknown");
    assert.match(worst("ProbarTotal").original.text, /Biblioteca de pruebas: el trabajo de AfirmarIgual no se mide/u);
});
