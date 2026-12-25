import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { RunTestsUseCase } from "../src/application/usecases/RunTestsUseCase.js";
import { GuiRuntimePreparation } from "../src/compiler/gui/GuiRuntimePreparation.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { TestExecutor, TestSessionProcess } from "../src/testing/index.js";
import { createTestFile } from "../extension/commands/CreateTestFile.js";
import {
    CLRS_CLI_PROJECT, CLRS_GUI_PROJECT, CLRS_STANDALONE_TEST_SOURCE, createTestSource
} from "../extension/getting-started/CLRSExampleProject.js";
import { createWorkspaceCapabilities } from "../extension/security/WorkspaceCapabilities.js";

/**
 * Los puntos de partida para escribir pruebas: el comando que crea el archivo,
 * los proyectos de ejemplo, los fragmentos y lo que enseñan las guías. Todo lo
 * que se le entrega a alguien para empezar se ejecuta aquí de verdad.
 */

const read = name => readFileSync(new URL(`../${name}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");

const runtimePreparation = new GuiRuntimePreparation({ dependencyManager: { async ensure() {
    return {
        entryUrl: new URL("./fixtures/gui/binding-testing-stub.mjs", import.meta.url).href,
        nodeExecutable: process.execPath, version: "4.1.1", gtkVersion: "4.10"
    };
} } });

/** Ejecuta un archivo de pruebas como la terminal: `[«título · caso», estado]` de cada resultado. */
async function run(sourceCode, files = {}) {
    const compilationService = new CompilationService({ sourceResolver: new MemorySourceResolver(files), runtimePreparation });
    const { ok, value, errors } = await new RunTestsUseCase({
        compilationService,
        testExecutor: new TestExecutor({
            generator: compilationService.generator, runtimePreparation,
            sessionProcess: new TestSessionProcess({ limits: { stepMs: 30000 } })
        })
    }).execute({ sourceCode, sourcePath: "/p/programa.prueba.clrs", workingDirectory: null });

    assert.ok(ok, errors?.map(error => [error.publicMessage, ...error.diagnostics?.map(({ message }) => message) ?? []].join("\n")).join("\n"));

    return value.results.map(({ title, caseName, status }) => [caseName == null ? title : `${title} · ${caseName}`, status]);
}

// Comando ----------------------------------------------------------------------------------

const uriOf = (fsPath, scheme = "file") => ({ scheme, path: fsPath, fsPath, toString: () => `${scheme}://${fsPath}` });

/** Un VS Code con esos archivos en `/p`, que recuerda lo que se muestra. */
function createVSCode(files, { active = null, isTrusted = true, choose = () => undefined } = {}) {
    const seen = { shown: [], messages: [], choices: null };
    const contents = new Map(Object.entries(files).map(([name, text]) => [`/p/${name}`, text]));
    const message = async text => { seen.messages.push(text); };

    return { seen, contents, vscode: {
        Uri: { joinPath: (base, ...parts) => uriOf(path.posix.join(base.path, ...parts)) },
        workspace: {
            isTrusted,
            asRelativePath: ({ path: value }) => path.posix.relative("/p", value),
            findFiles: async (pattern, excluded) => {
                assert.equal(pattern, "**/*.clrs");
                assert.match(excluded, /node_modules.*\*\.prueba\.clrs/u);
                return [...contents.keys()].filter(name => name.endsWith(".clrs") && !name.endsWith(".prueba.clrs")).map(name => uriOf(name));
            },
            fs: {
                async stat({ path: name }) { if (!contents.has(name)) { throw new Error("no existe"); } },
                async writeFile({ path: name }, bytes) { contents.set(name, new TextDecoder().decode(bytes)); }
            },
            openTextDocument: async source => source.content == null ? { uri: source, text: contents.get(source.path) } : { text: source.content, ...source }
        },
        window: {
            activeTextEditor: active == null ? undefined : { document: active },
            showTextDocument: async document => { seen.shown.push(document); },
            showInformationMessage: message, showWarningMessage: message,
            showQuickPick: async (items, options) => { seen.choices = { items, options }; return choose(items); }
        }
    } };
}

async function create(files, options) {
    const { seen, contents, vscode } = createVSCode(files, options);
    const result = await createTestFile({ vscode, languageId: "clrs-es", capabilities: createWorkspaceCapabilities(vscode.workspace) });

    return { ...seen, contents, status: result.status, created: result.uri?.path ?? null };
}

const program = (name, scheme) => ({ languageId: "clrs-es", uri: uriOf(name, scheme) });

test("el comando crea las pruebas junto al programa activo, y pasan tal como están", async () => {
    const source = "Doble(n)\n    retornar n * 2\n";
    const { status, created, contents, shown, messages } = await create({ "lib/orden.clrs": source }, { active: program("/p/lib/orden.clrs") });

    assert.deepEqual([status, created, messages], ["created", "/p/lib/orden.prueba.clrs", []]);
    assert.equal(shown[0].uri.path, created);
    assert.match(contents.get(created), /^incluir "clrs\.lib\.tst"\nincluir "\.\/orden\.clrs"\n/u);
    assert.deepEqual(await run(createTestSource("programa.clrs"), { "/p/programa.clrs": source }), [["Ejemplo", "passed"]]);
});

test("el comando nunca reemplaza unas pruebas ni escribe sin confianza", async () => {
    const files = { "orden.clrs": "x = 1\n", "orden.prueba.clrs": "mis pruebas" };
    const existing = await create(files, { active: program("/p/orden.clrs") });

    assert.equal(existing.status, "exists");
    assert.equal(existing.contents.get("/p/orden.prueba.clrs"), "mis pruebas");
    assert.equal(existing.shown[0].text, "mis pruebas");
    assert.match(existing.messages[0], /«orden\.prueba\.clrs» ya existe/u);

    // Desde el archivo de pruebas se busca el programa, no unas pruebas de las pruebas.
    assert.equal((await create(files, { active: program("/p/orden.prueba.clrs") })).status, "exists");

    const restricted = await create({ "orden.clrs": "x = 1\n" }, { active: program("/p/orden.clrs"), isTrusted: false });
    assert.deepEqual([restricted.status, restricted.contents.size, restricted.shown.length], ["restricted", 1, 0]);
    assert.match(restricted.messages[0], /modo restringido/u);
});

test("sin un programa activo pregunta cuál, y un programa sin guardar no se puede incluir", async () => {
    const files = { "lib/b.clrs": "", "a.clrs": "", "lib/b.prueba.clrs": "" };
    const chosen = await create(files, { choose: items => items.at(-1) });

    assert.deepEqual(chosen.choices.items.map(({ label, description }) => [label, description]), [["a.clrs", ""], ["b.clrs", "lib"]]);
    assert.equal(chosen.status, "exists");
    assert.deepEqual([(await create(files)).status, (await create(files)).shown.length], ["cancelled", 0]);
    // Con uno solo no hay nada que preguntar.
    assert.equal((await create({ "a.clrs": "" })).created, "/p/a.prueba.clrs");

    const unsaved = await create({}, { active: program("Untitled-1", "untitled") });
    assert.deepEqual([unsaved.status, unsaved.shown.length], ["unsaved-program", 0]);
    assert.match(unsaved.messages[0], /^Guarda el programa/u);
});

test("sin programas abre un ejemplo completo sin guardarlo", async () => {
    const { status, shown, contents } = await create({});

    assert.deepEqual([status, contents.size, shown[0].text], ["standalone", 0, CLRS_STANDALONE_TEST_SOURCE]);
    assert.deepEqual(await run(CLRS_STANDALONE_TEST_SOURCE), [["Doble", "passed"]]);
});

// Proyectos de ejemplo -----------------------------------------------------------------------

test("los proyectos de ejemplo tienen un programa y unas pruebas que pasan", async () => {
    for (const [project, title] of [[CLRS_CLI_PROJECT, "Saludo"], [CLRS_GUI_PROJECT, "Saludar"]]) {
        const [source, tests] = project.files;

        assert.deepEqual([source.relativePath, tests.relativePath], ["programa.clrs", "programa.prueba.clrs"]);
        assert.deepEqual(await run(tests.content, { "/p/programa.clrs": source.content }), [[title, "passed"]]);
        // Y comprueban algo: con otro saludo, fallan.
        const [[, status]] = await run(tests.content, { "/p/programa.clrs": source.content.replaceAll("¡Hola", "¡Adiós") });
        assert.equal(status, "failed");
    }
});

// Fragmentos ---------------------------------------------------------------------------------

/** Lo que inserta un fragmento si se aceptan sus valores, o los que se den por número. */
function expand({ body }, values = {}) {
    return body.join("\n").replaceAll("\t", "    ")
        .replaceAll("${1:${TM_FILENAME_BASE/\\.prueba$//}}", "programa")
        .replaceAll(/\$\{(\d+):([^}]*)\}/gu, (_, index, text) => values[index] ?? text);
}

test("los fragmentos escriben pruebas que se ejecutan", async () => {
    const snippets = JSON.parse(read("extension/snippets/clrs-testing.code-snippets"));
    const manifest = JSON.parse(read("package.json"));
    const files = { "/p/programa.clrs": "Doble(n)\n    retornar n * 2\n" };

    assert.ok(manifest.contributes.snippets.some(item => item.path === "./extension/snippets/clrs-testing.code-snippets"));
    assert.deepEqual(Object.values(snippets).map(({ prefix }) => prefix), ["prueba", "pruebacasos", "archivopruebas"]);

    const start = expand(snippets["Archivo de Pruebas"], { 2: "Uno", 3: "2", 4: "Doble(1)" });
    const single = expand(snippets.Prueba, { 1: "Dos", 2: "4", 3: "Doble(2)" });
    const cases = expand(snippets["Prueba con Casos"], { 1: "Doble", 2: "Doble", 5: "2" });

    assert.deepEqual(await run([start, single, cases].join("\n\n"), files), [
        ["Uno", "passed"], ["Dos", "passed"], ["Doble · caso normal", "passed"], ["Doble · caso límite", "passed"]
    ]);
});

// Guías ----------------------------------------------------------------------------------------

/** Los ejemplos de una sección que son archivos de pruebas. */
const examplesOf = (text, start, end, language) => [...text.slice(text.indexOf(start), text.indexOf(end))
    .matchAll(new RegExp(`\`\`\`${language}\\n([^]*?)\\n\`\`\``, "gu"))].map(([, code]) => code);

test("los ejemplos de la guía y de Copilot se ejecutan", async () => {
    const files = {
        "/p/orden.clrs": "incluir \"clrs.lib.std\"\nOrdenarPorInsercion(A)\n    para i = 1 hasta Longitud(A) - 1\n        clave = A[i]\n        j = i - 1\n" +
            "        mientras j >= 0 y A[j] > clave\n            A[j + 1] = A[j]\n            j = j - 1\n        A[j + 1] = clave\n    retornar A\n"
    };
    const guide = examplesOf(read("README.md"), "<a id=\"biblioteca-pruebas\"></a>", "<a id=\"analisis-algoritmico\"></a>", "clrs-es");
    const programs = guide.filter(code => /^Principal\(\)/mu.test(code) && !code.includes("clrs.lib.tst"));
    const tests = guide.filter(code => /^Probar/mu.test(code));

    assert.equal(programs.length, 1);
    assert.ok(tests.length >= 4, `sólo ${tests.length} ejemplos`);
    for (const code of [...tests, ...examplesOf(read("copilot/clrs.instructions.md"), "## Biblioteca de pruebas", "## Corrección de errores", "clrs")]) {
        const results = await run(code, { ...files, "/p/suma.clrs": programs[0] });

        assert.ok(results.length > 0 && results.every(([, status]) => status === "passed"), `${JSON.stringify(results)}\n${code}`);
    }
});

test("nada de lo que se ofrece para empezar menciona ya los archivos anteriores", () => {
    const manifest = JSON.parse(read("package.json"));
    const offered = [
        "extension/commands/GettingStartedCommands.js", "extension/commands/ContextualStartCommands.js",
        "extension/getting-started/CLRSContextualStart.js", "extension/getting-started/CLRSExampleProject.js",
        "extension/images/screenshots/start/start-test.svg", "copilot/clrs.instructions.md", "docs/extension/getting-started.md"
    ].map(name => [name, read(name)]);

    offered.push(["package.json", JSON.stringify([manifest.contributes.walkthroughs, manifest.contributes.commands])]);
    for (const [name, text] of offered) {
        assert.doesNotMatch(text, /clrs-tests|\bsuites?\b|expectedOutput/iu, name);
    }
    // La guía sólo los nombra para explicar cómo pasar sus casos.
    const readme = read("README.md");
    const migration = readme.slice(readme.indexOf("## **Pasar de"), readme.indexOf("<a id=\"analisis-algoritmico\"></a>"));
    assert.doesNotMatch(readme.replace(migration, ""), /clrs-tests|expectedOutput/iu);
    assert.match(migration, /expectedOutput[^]*AfirmarIgual/u);
});
