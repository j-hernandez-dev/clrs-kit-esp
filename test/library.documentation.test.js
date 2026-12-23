import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { parseSource, tokenizeSource } from "../src/language/LanguageFrontend.js";
import { LIBRARY_MODULE_NAMES, libraryModuleOf } from "../src/standard-library/LibraryNames.js";
import { CLRS_CLI_PROGRAM_SOURCE, CLRS_GUI_PROGRAM_SOURCE } from "../extension/getting-started/CLRSExampleProject.js";

/**
 * Los ejemplos que alguien puede copiar (README, plantillas, instrucciones de
 * Copilot y fragmentos) incluyen las bibliotecas que usan, y solo esas.
 */

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const README = read("README.md");
const COPILOT = read("copilot/clrs.instructions.md");

// Continúa el ejemplo anterior del README, que ya incluye la biblioteca.
const CONTINUATIONS = new Set(["Establecer(boton, \"texto\", \"Aceptar\")"]);

function examples(text, language) {
    return [...text.matchAll(new RegExp(`\`\`\`${language}\\n([\\s\\S]*?)\\n\`\`\``, "gu"))].map(match => match[1]);
}

/** Bibliotecas que incluye un ejemplo y bibliotecas de las funciones que usa. */
function librariesOf(source) {
    return {
        included: parseSource(source).ast.includes.map(node => node.path.value).filter(path => path.startsWith("clrs.lib.")),
        used: LIBRARY_MODULE_NAMES.filter(library =>
            tokenizeSource(source).some(token => libraryModuleOf(token.image) === library))
    };
}

function isProgram(source) {
    try {
        parseSource(source);
        return true;
    } catch {
        return false; // Listas de operadores y salidas de ejemplo.
    }
}

function run(source) {
    const service = new CompilationService();
    const { ast, semanticModel, sources } = service.prepareSource(source, "/p/main.clrs");
    const { generatedCode } = service.createArtifact(ast, "/p/main.clrs", { semanticModel, sources });
    const execution = spawnSync(process.execPath, ["--input-type=module"], {
        // Solo corta un proceso colgado: con la suite en paralelo Node tarda en arrancar.
        input: generatedCode, encoding: "utf8", timeout: 60000, windowsHide: true
    });

    assert.equal(execution.status, 0, execution.stderr);
    return execution.stdout.trim().split(/\r?\n/u);
}

test("cada ejemplo publicado incluye las bibliotecas que usa", () => {
    const published = [
        ...examples(README, "clrs-es").filter(isProgram),
        ...examples(COPILOT, "clrs"),
        CLRS_CLI_PROGRAM_SOURCE,
        CLRS_GUI_PROGRAM_SOURCE
    ].filter(source => !CONTINUATIONS.has(source.split("\n")[0]));
    let withLibrary = 0;

    for (const source of published) {
        const { included, used } = librariesOf(source);

        // Una cabecera sola muestra cómo se escribe la línea.
        if (parseSource(source).ast.statements.length > 0) {
            assert.deepEqual([...included].sort(), [...used].sort(), source);
        }
        withLibrary += Number(used.length > 0);
    }
    assert.ok(withLibrary >= 12, `solo ${withLibrary} ejemplos usan bibliotecas`);
});

test("el README explica las bibliotecas con un ejemplo que funciona y el mensaje real", () => {
    const section = /\n## \*\*Inclusión de bibliotecas\*\*\n([\s\S]*?)\n<a id=/u.exec(README)?.[1];

    assert.ok(section, "el README describe la inclusión de bibliotecas");
    for (const library of LIBRARY_MODULE_NAMES) {
        assert.ok(section.includes(`| \`"${library}"\` |`), library);
        assert.ok(README.includes(`\n\`\`\`clrs-es\nincluir "${library}"\n\`\`\`\n`), library);
    }

    const [example] = examples(section, "clrs-es");
    assert.deepEqual(run(example), ["Elementos: 3", "Suma: 27"]);

    const { diagnostics } = new LanguageDiagnosticsService()
        .analyze(example.replace("incluir \"clrs.lib.std\"\n", ""), { sourcePath: "/p/main.clrs" });
    assert.equal(diagnostics[0].message, examples(section, "text")[0]);
});

test("los enlaces internos del README llevan a una sección", () => {
    const anchors = new Set([...README.matchAll(/<a id="([^"]+)"><\/a>/gu)].map(match => match[1]));
    const links = [...README.matchAll(/\]\(#([^)]+)\)/gu)].map(match => match[1]);

    assert.ok(links.includes("inclusion-bibliotecas") && links.includes("diagrama-inclusiones"));
    assert.deepEqual(links.filter(link => !anchors.has(link)), []);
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
