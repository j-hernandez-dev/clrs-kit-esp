import assert from "node:assert/strict";
import test from "node:test";

import { MemorySourceResolver } from "./support/MemorySourceResolver.js";
import { readRequirementComments } from "../src/requirements/RequirementCommentReader.js";
import { RequirementIntelligenceService } from "../src/requirements/RequirementIntelligenceService.js";
import { RequirementProjectService } from "../src/requirements/RequirementProjectService.js";
import { createRandom, pick } from "./support/RandomPrograms.js";
import { createRequirementSheet } from "./support/RequirementSheets.js";
import { programReader } from "./support/ProgramReader.js";

/**
 * Requisitos al azar. Para explorar otros:
 * `CLRS_REQUIREMENT_SEED=5000 node --test test/requirements.contrast.test.js`.
 */

const SEED = Number(process.env.CLRS_REQUIREMENT_SEED ?? 1);
const COUNT = Number(process.env.CLRS_REQUIREMENT_COUNT ?? 400);

function* sheets() {
    for (let seed = SEED; seed < SEED + COUNT; seed += 1) {
        const random = createRandom(seed);

        yield { random, ...createRequirementSheet(random, `RF-${String(1 + seed % 900).padStart(3, "0")}`) };
    }
}

test("un requisito se lee igual con cualquier formato", () => {
    for (const { source, expected } of sheets()) {
        const { requirements: [requirement], warnings } = readRequirementComments(source);

        assert.deepEqual(warnings.map(({ message }) => message), [], source);
        assert.deepEqual({
            id: requirement.idText, name: requirement.name, description: requirement.description,
            tables: requirement.tables.map(({ title, columns, rows }) => ({
                title, columns, rows: rows.map(({ label, value, attribute }) => ({ label, value, attribute }))
            }))
        }, expected, source);
    }
});

test("aceptar cualquier sugerencia no estropea el requisito", async () => {
    const service = new RequirementIntelligenceService({
        projectService: new RequirementProjectService({ readFunctions: source => programReader.readFunctions(source), sourceResolver: new MemorySourceResolver({}) })
    });
    // Lo que queda por escribir no es un error de lo que se insertó.
    const unfinished = new Set(["EMPTY_LABEL", "UNNAMED_SECTION"].map(code => `CLRS_REQUIREMENT_${code}`));
    let accepted = 0;

    for (const { random, source } of sheets()) {
        const lines = source.split(/(?<=\n)/u);
        const marks = lines.keys().filter(index => index > 1 && /^\s*\*?\s*#(?!1|cabecera)[a-z]/u.test(lines[index])).toArray();
        const at = pick(random, marks);
        // Una línea nueva antes de otra marca, a su altura o con demasiada sangría.
        const prefix = `${lines[at].slice(0, lines[at].indexOf("#"))}${random() < 0.3 ? "    " : ""}`;
        const written = `${lines.slice(0, at).join("")}${prefix}#`;
        const document = `${written}${source.includes("\r\n") ? "\r\n" : "\n"}${lines.slice(at).join("")}`;

        for (const item of await service.getCompletions({ sourceCode: document, documentName: "a.clrs", sourcePath: null }, written.length)) {
            const result = accept(document, item);
            const problems = readRequirementComments(result).warnings.filter(({ code }) => !unfinished.has(code));

            assert.deepEqual(problems.map(({ message }) => message), [], `${item.label}\n${result}`);
            accepted += 1;
        }
    }

    assert.ok(accepted > COUNT * 5, `Sólo hubo ${accepted} sugerencias.`);
});

/** Lo que hace VS Code: repite la sangría de la línea y deja los textos de ejemplo. */
function accept(source, { startOffset, endOffset, insertText, suggestNext, reindent }) {
    const lineStart = source.lastIndexOf("\n", startOffset - 1) + 1;
    const [indent] = /^[ \t]*/u.exec(reindent?.newText ?? source.slice(lineStart, startOffset));
    const text = insertText.replace(/\$\{\d+:([^}]*)\}|\$\d+/gu, "$1").replaceAll("\t", "    ")
        .replaceAll("\n", `${source.includes("\r\n") ? "\r\n" : "\n"}${indent}`);

    return source.slice(0, reindent?.startOffset ?? startOffset) + (reindent?.newText ?? "") + text + (suggestNext ? " " : "") +
        source.slice(endOffset);
}
