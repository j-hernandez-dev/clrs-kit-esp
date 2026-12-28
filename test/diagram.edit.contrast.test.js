import assert from "node:assert/strict";
import test from "node:test";

import { parseSource, tryParseSource } from "../src/language/LanguageFrontend.js";
import { walkStatements } from "../src/diagram/model/ProgramPaths.js";
import { applyIntent, findEditProblem, listEdits, openDiagram } from "./support/DiagramEditContrast.js";
import { createFormattedProgram } from "./support/FormattedPrograms.js";
import { createRandom, pick } from "./support/RandomPrograms.js";

/**
 * Todas las ediciones posibles de programas al azar. Para explorar más semillas:
 * `CLRS_DIAGRAM_EDIT_SEED=5000 node --test test/diagram.edit.contrast.test.js`.
 */

const FIRST_SEED = Number(process.env.CLRS_DIAGRAM_EDIT_SEED ?? 1);
const EMPTY_BLOCK = "CLRS_DIAGRAM_EDIT_EMPTY_BLOCK";

function contrast(source, diagram, options) {
    let applied = 0;

    for (const edit of listEdits(diagram.model)) {
        if (options?.isFragment && edit.kind === "crear") { continue; }

        const context = () => `${edit.name}\n${source}`;
        let result;

        try {
            result = applyIntent(source, diagram.capture, edit.intent);
        } catch (error) {
            // Un bloque obligatorio no puede quedar vacío; cualquier otro rechazo es un fallo.
            assert.equal(error.code, EMPTY_BLOCK, `${error.message} ${error.diagnostics?.[0]?.message ?? ""}\n${context()}`);
            assert.equal(edit.kind, "eliminar", context());
            continue;
        }

        assert.equal(findEditProblem(source, result, edit, options), null, `${context()}\n--- resultado\n${result}`);
        options?.check?.(result, context);
        applied += 1;
    }

    return applied;
}

for (const [name, seeds, options] of [
    ["cada edición posible deja exactamente el programa que dice, con sus comentarios", 9, {}],
    ["también con funciones declaradas dentro de otras", 6, { hasInnerFunctions: true }],
    ["también con estructuras, métodos y punteros", 8, { hasStructures: true }]
]) {
    test(name, () => {
        let applied = 0;

        for (let seed = FIRST_SEED; seed < FIRST_SEED + seeds; seed += 1) {
            const source = createFormattedProgram(seed, options);

            applied += contrast(source, openDiagram(source));
        }

        assert.ok(applied > seeds * 60, `Sólo se aplicaron ${applied} ediciones.`);
    });
}

test("desde el diagrama de una parte se edita igual, y el archivo entero sigue siendo válido", () => {
    let drawn = 0;

    for (let seed = FIRST_SEED; seed < FIRST_SEED + 30; seed += 1) {
        const source = createFormattedProgram(seed);
        const statements = [...walkStatements(parseSource(source).ast.statements)].map(({ statement }) => statement);

        if (statements.length === 0) { continue; }

        const { startLine, endLine } = pick(createRandom(seed), statements).location;
        const lines = source.split(/(?<=\n)/u);
        const [before, fragment, after] = [lines.slice(0, startLine - 1), lines.slice(startLine - 1, endLine), lines.slice(endLine)].map(part => part.join(""));

        // Quien elige las líneas puede dejar fuera el final de un comentario.
        if (!tryParseSource(fragment, { isFragment: true }).ok) { continue; }

        drawn += 1;
        contrast(fragment, openDiagram(fragment, { origin: { startLine, startColumn: 1 }, surroundings: { before, after } }), {
            isFragment: true,
            check: (result, context) => assert.equal(tryParseSource(before + result + after).ok, true, `Rompe el archivo: ${context()}`)
        });
    }

    assert.ok(drawn > 20, `Sólo se dibujaron ${drawn} partes.`);
});
