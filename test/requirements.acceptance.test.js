import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { decodeGeneratedPdf } from "../extension/security/GeneratedPdf.js";
import { createSpecificationPdf } from "../frontend/src/requirements/pdf/SpecificationPdf.js";
import { NodeSourceResolver } from "../src/infrastructure/sources/NodeSourceResolver.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { MemorySourceResolver } from "../src/language/linking/SourceResolver.js";
import { readRequirementComments } from "../src/requirements/RequirementCommentReader.js";
import { REQUIREMENT_LABELS } from "../src/requirements/RequirementLabels.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { createRequirementSpecification } from "../src/requirements/RequirementSpecification.js";
import { createSpecificationMarkdown } from "../src/requirements/SpecificationMarkdown.js";
import { FONTS, ICON, parsePdf, readTexts } from "./fixtures/pdf/PdfReader.js";
import { programReader } from "./support/ProgramReader.js";

/**
 * Aceptación del módulo de requisitos: un proyecto de varios archivos en el
 * disco, desde sus comentarios hasta los archivos exportados, y la guía del
 * README. Las piezas tienen sus pruebas en `requirements.*.test.js`.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROJECT = path.join(ROOT, "test", "fixtures", "requirements", "ordenamiento");
const FILES = ["principal.clrs", "lib/orden.clrs", "pruebas/orden.clrs"];
const read = file => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const readFile = name => read(path.join(PROJECT, ...name.split("/")));

async function specify(name) {
    const service = new RequirementProjectService({ readFunctions: programReader.readFunctions, sourceResolver: new NodeSourceResolver() });

    return createRequirementSpecification(await service.load({
        sourceCode: readFile(name), documentName: path.basename(name), sourcePath: path.join(PROJECT, ...name.split("/"))
    })).specification;
}

test("el proyecto de ejemplo da la misma especificación desde cualquiera de sus archivos", async () => {
    for (const name of FILES) {
        const specification = await specify(name);

        assert.deepEqual([specification.title, specification.fileCount, specification.warnings], ["Ordenamiento de secuencias", 3, []]);
        assert.equal(createSpecificationMarkdown(specification), readFile("especificacion.md"), name);
    }
});

test("el PDF del ejemplo contiene todo lo que hay en el Markdown", async () => {
    const bytes = await createSpecificationPdf({
        specification: await specify("principal.clrs"), product: { name: "CLRS Kit", version: "9.9.9" }, icon: ICON, fonts: FONTS
    });
    const { pages, fonts } = parsePdf(bytes);
    const compact = text => text.replace(/[\s•-]+/gu, "");
    const written = compact(pages.flatMap(page => readTexts(page, fonts)
        .filter(({ y }) => y < 765 && y > 40).map(({ text }) => text)).join(" "));

    decodeGeneratedPdf(Buffer.from(bytes).toString("base64"));
    for (const line of readFile("especificacion.md").split("\n")) {
        const parts = line.replace(/^#+ /u, "").replace(/ · /u, "|").replaceAll("`", "").replace(/ \((\S+\.clrs)\)/gu, "|$1")
            .split(/<br>|\|| — /u);
        for (const part of parts.map(compact)) {
            assert.ok(written.includes(part), `Falta en el PDF: ${part}`);
        }
    }
});

test("los comentarios de requisitos no cambian el programa", () => {
    const run = name => spawnSync(process.execPath, [path.join(ROOT, "src", "compiler", "CliEntry.js"), path.join(PROJECT, name)], {
        encoding: "utf8", env: { ...process.env, NO_COLOR: "1" }, timeout: 60_000
    });

    const main = run("principal.clrs");
    assert.equal(main.status, 0, main.stdout + main.stderr);
    assert.match(main.stdout, /\n\[1, 2, 3, 3\]\n/u);
    assert.match(run("pruebas/orden.clrs").stdout, /Con repetidos: {2}\[1, 2, 3, 3\]\nVacío: {2}\[\]/u);
});

test("dar formato al ejemplo no cambia sus requisitos", () => {
    for (const name of FILES) {
        const source = readFile(name);
        const formatted = new CLRSFormatter().format(source, { ast: parseSource(source).ast, tabSize: 4, insertSpaces: true });

        assert.equal(formatted, source, `${name} ya tiene el formato del kit`);
    }
});

const GUIDE = /\n# \*\*📋 Especificación de requisitos\*\*\n([\s\S]*)$/u.exec(read(path.join(ROOT, "README.md")))[1];

test("los ejemplos de la guía son válidos y forman un proyecto sin avisos", async () => {
    const examples = [...GUIDE.matchAll(/```clrs-es\n([\s\S]*?)\n```/gu)].map(([, source]) => `${source}\n`);

    assert.equal(examples.length, 4);
    for (const source of examples) {
        assert.doesNotThrow(() => parseSource(source), source);
        assert.deepEqual(readRequirementComments(source).warnings, [], source);
    }

    // El segundo amplía el primero; con el requisito que falta, el proyecto queda completo.
    const [, complete, project, links] = examples;
    const files = {
        "/p/principal.clrs": project + complete, "/p/orden.clrs": links,
        "/p/memoria.clrs": "/*\n#id RNF-001\n#requisito Memoria\n#descripcion O(1).\n*/\n"
    };
    const service = new RequirementProjectService({ readFunctions: programReader.readFunctions, sourceResolver: new MemorySourceResolver(files) });
    const { title, requirements, warnings } = await service.load({
        sourceCode: files["/p/principal.clrs"], documentName: "principal.clrs", sourcePath: "/p/principal.clrs"
    });

    assert.deepEqual([title, warnings], ["Ordenamiento de secuencias", []]);
    const [{ tables, implementations, verifications }] = requirements;
    assert.deepEqual(tables.map(table => table.title), ["Gestión", "Pruebas de aceptación", "Material de apoyo"]);
    assert.deepEqual([implementations[0].functionName, verifications[0].functionName], ["OrdenarPorInsercion", "ProbarOrdenados"]);
});

test("la guía describe todas las etiquetas con el nombre que muestra la ficha", () => {
    const rows = new Map([...GUIDE.matchAll(/^\| `#([a-z]+)` \| ([^|]+?) \| [^|]+ \|$/gmu)].map(([, name, title]) => [name, title]));

    for (const [name, { title, role }] of REQUIREMENT_LABELS) {
        assert.ok(GUIDE.includes(`#${name}`), name);

        if (role === "row" && !["extra", "criterio"].includes(name)) {
            assert.equal(rows.get(name), title, name);
        }
    }
    for (const name of rows.keys()) {
        assert.ok(REQUIREMENT_LABELS.has(name), name);
    }

    const snippets = JSON.parse(read(path.join(ROOT, "extension", "snippets", "clrs-requirements.code-snippets")));
    for (const { prefix } of Object.values(snippets)) {
        assert.ok(GUIDE.includes(`\`${prefix}\``), prefix);
    }
});
