import test from "node:test";
import assert from "node:assert/strict";

import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";
import { getSemanticNavigationIndex } from "../src/semantic/SemanticNavigationIndex.js";
import { CLRSCorrectionExplanationPlanner } from "../src/language/corrections/index.js";

function analyze(sourceCode) {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost() {
            return null;
        }
    }).analyzeDocument({ uri: "file:///bloques.clrs", version: 1, getText: () => sourceCode });
}

test("las referencias y el hover distinguen variables hermanas del mismo nombre", () => {
    const sourceCode = ["para i = 1 hasta 2", "    escribir i", "para i = 1 hasta 3", "    escribir i"].join("\n");
    const snapshot = analyze(sourceCode);
    const references = getSemanticNavigationIndex(snapshot)
        .getReferencesAt({ line: 2, column: 14 })
        .map(occurrence => occurrence.location.startLine);
    const hover = new LanguageIntelligenceService()
        .getHover({ sourceCode, snapshot, position: { line: 4, column: 14 } });

    assert.deepEqual(references, [1, 2]);
    assert.match(hover.documentation, /Definición: línea 3/u);
    assert.match(hover.documentation, /hasta el final de su bloque/u);
});

test("renombrar una variable de un ciclo no cambia la de un ciclo hermano", () => {
    const sourceCode = ["para i = 1 hasta 2", "    escribir i", "para i = 1 hasta 3", "    escribir i"].join("\n");
    const plan = new RenameService().planRename({
        snapshot: analyze(sourceCode),
        position: { line: 2, column: 14 },
        newName: "k"
    });

    assert.deepEqual(
        plan.edits.map(edit => edit.location.startLine).sort(),
        [1, 2]
    );
});

test("renombrar no puede capturar una variable declarada en un bloque interno", () => {
    const sourceCode = [
        "total = 0",
        "si VERDAD",
        "    extra = 1",
        "    escribir extra",
        "escribir total"
    ].join("\n");

    assert.throws(
        () => new RenameService().planRename({
            snapshot: analyze(sourceCode),
            position: { line: 1, column: 1 },
            newName: "extra"
        }),
        error => error.code === "CLRS_RENAME_COLLISION"
    );
});

test("las acciones rápidas orientan los diagnósticos de ámbito de bloque sin editar", () => {
    const explain = sourceCode => {
        const snapshot = analyze(sourceCode);

        return new CLRSCorrectionExplanationPlanner().planExplanatoryCorrections({
            sourceCode,
            diagnostics: snapshot.diagnostics
        });
    };
    const [loop] = explain(["para i = 1 hasta 2", "    escribir i", "escribir i"].join("\n"));
    const [block] = explain(["si VERDAD", "    r = 1", "escribir r"].join("\n"));
    const [before] = explain(["escribir x", "x = 1"].join("\n"));
    const [local] = explain(["total = 5", "F()", "    total = total + 1", "    retornar total", "escribir F()"].join("\n"));

    assert.equal(loop.correctionId, "declare-before-block");
    assert.match(loop.explanation.title, /pertenece al ciclo «para»/u);
    assert.equal(block.correctionId, "declare-before-block");
    assert.match(block.explanation.title, /sólo existe dentro del bloque/u);
    assert.equal(before.correctionId, "assign-before-first-read");
    assert.match(before.explanation.title, /antes de su primera asignación/u);
    assert.equal(local.correctionId, "assign-before-first-read");
    assert.match(local.explanation.title, /es una variable local/u);

    for (const plan of [loop, block, before, local]) {
        assert.deepEqual(plan.edits, []);
    }
});
