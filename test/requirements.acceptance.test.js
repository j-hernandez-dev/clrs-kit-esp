import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { decodeGeneratedPdf } from "../extension/security/GeneratedPdf.js";
import { createSpecificationPdf } from "../frontend/src/requirements/pdf/SpecificationPdf.js";
import { NodeSourceResolver } from "../src/infrastructure/sources/NodeSourceResolver.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { createRequirementSpecification } from "../src/requirements/RequirementSpecification.js";
import { createSpecificationMarkdown } from "../src/requirements/SpecificationMarkdown.js";
import { FONTS, ICON, parsePdf, readTexts } from "./fixtures/pdf/PdfReader.js";
import { programReader } from "./support/ProgramReader.js";
import { runProgram } from "./support/SdkPrograms.js";

/**
 * Aceptación del módulo de requisitos: un proyecto de varios archivos en el
 * disco, desde sus comentarios hasta los archivos exportados. Las piezas tienen sus pruebas en `requirements.*.test.js`.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PROJECT = path.join(ROOT, "test", "fixtures", "requirements", "ordenamiento");
const FILES = ["principal.clrs", "lib/orden.clrs", "pruebas/orden.clrs"];
const read = file => readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const readFile = name => read(path.join(PROJECT, ...name.split("/")));

async function specify(name) {
    const service = new RequirementProjectService({ readFunctions: source => programReader.readFunctions(source), sourceResolver: new NodeSourceResolver() });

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
        specification: await specify("principal.clrs"), product: { name: "CLRS Kit Español", version: "9.9.9" }, icon: ICON, fonts: FONTS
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

test("los comentarios de requisitos no cambian el programa", async () => {
    const files = Object.fromEntries(FILES.map(name => [`/p/${name}`, readFile(name)]));
    const { status, output } = await runProgram(readFile("principal.clrs"), { files });

    assert.equal(status, 0);
    assert.ok(output.includes("[1, 2, 3, 3]"));
});
