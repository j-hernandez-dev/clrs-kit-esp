import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";

/**
 * Las pruebas se escriben con `clrs.lib.tst`. Hasta la 2.2.0 eran archivos
 * `.clrs-tests.json`, con su propio ejecutor, sus comparadores y marcas de
 * cobertura en todos los programas. Nada de eso debe volver.
 */

const at = path => new URL(`../${path}`, import.meta.url);
const read = path => readFileSync(at(path), "utf8");
const manifest = JSON.parse(read("package.json"));

const FORMAT = /clrs-tests|"expectedOutput"/u;
const CODE = new RegExp([
    // Los nombres del marco anterior. El proveedor de etiquetas es de la biblioteca nueva.
    "CLRSTest(?!TagProvider)", "CLRSNodeTest", "createFirstTestSuite", "testSuiteUris", "ExternalSource", "__clrsTest(?!s)",
    // Su canal con el programa: entrada, semilla y resultado de cada caso.
    "CLRS_TEST_(?:DEBUG|INPUT_FILE|LIMITS|DOCUMENT|COMPARISON|PROCESS|EXECUTION)", "\"test-result\"", "awaitProcess",
    // Y su cobertura, que iba en la traza de cualquier programa.
    "recordRuntimeCoverage", "coverage-truncated", "ExecutionCoverage"
].join("|"), "u");

/** Los archivos de texto de una carpeta. */
function listFiles(folder) {
    return readdirSync(at(folder), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && /\.(?:c?js|mjs|jsx|css|json|md|svg|code-snippets)$/u.test(entry.name))
        .map(entry => `${entry.parentPath.replaceAll("\\", "/").split("/").slice(-20).join("/")}/${entry.name}`)
        .map(path => path.slice(path.lastIndexOf(`/${folder}/`) + 1));
}

test("el código no conserva nada del marco anterior", () => {
    const files = ["src", "extension", "frontend/src", "scripts", "copilot"].flatMap(listFiles);

    assert.ok(files.length > 500, `sólo ${files.length} archivos`);
    for (const path of files) {
        const text = read(path);

        assert.doesNotMatch(text, FORMAT, path);
        assert.doesNotMatch(text, CODE, path);
    }
    assert.deepEqual(readdirSync(at("src/testing"), { withFileTypes: true }).filter(entry => entry.isDirectory()), []);
    assert.equal(existsSync(at("extension/schemas")), false);
});

test("el manifiesto no reconoce los archivos anteriores ni ejecuta sus pruebas", () => {
    assert.doesNotMatch(JSON.stringify(manifest), FORMAT);
    assert.doesNotMatch(JSON.stringify(manifest), CODE);
    assert.ok(manifest.activationEvents.includes("workspaceContains:**/*.prueba.clrs"));
    assert.deepEqual(Object.values(manifest.scripts).flatMap(script => script.match(/test\/[\w.-]+\.test\.js/gu) ?? [])
        .filter(path => !existsSync(at(path))), []);
});

test("las pruebas y sus archivos de apoyo tampoco dependen de él", () => {
    // Esta prueba y la de los primeros pasos los nombran para buscarlos; lo demás es historia.
    const isException = path => /^test\/(?:testing\.(?:retirement|start)\.test\.js|fixtures\/gui\/testing-evidence\.md|internal\/)/u.test(path);

    for (const path of listFiles("test").filter(path => !isException(path))) {
        assert.doesNotMatch(read(path), FORMAT, path);
        assert.doesNotMatch(read(path), CODE, path);
    }
});

test("la documentación sólo los nombra al contar qué pasó con ellos", () => {
    // El diseño de la biblioteca y la línea base de la 2.0.4 son historia.
    const isHistory = path => path === "docs/testing/library-3.0.md" || path.startsWith("docs/architecture/baseline");

    for (const path of listFiles("docs").filter(path => !isHistory(path))) {
        assert.doesNotMatch(read(path), FORMAT, path);
        assert.doesNotMatch(read(path), CODE, path);
    }
});

test("un programa normal no mide su cobertura", () => {
    const { ast } = parseSource("Doble(n)\n    si n > 0\n        retornar n * 2\n    retornar 0\n\nPrincipal()\n    para i = 1 hasta 3\n        escribir Doble(i)\n");

    assert.doesNotMatch(new JavaScriptGenerator().generate(ast).generatedCode, /coverage/iu);
});
