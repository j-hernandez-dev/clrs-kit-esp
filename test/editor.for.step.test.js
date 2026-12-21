import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { DocumentAnalysisService } from "../src/language/analysis/DocumentAnalysisService.js";
import { LanguageDiagnosticsService } from "../src/language/diagnostics/LanguageDiagnosticsService.js";
import { LanguageIntelligenceService } from "../src/language/intelligence/LanguageIntelligenceService.js";
import { RenameService } from "../src/language/refactoring/RenameService.js";
import { CLRSFormatter } from "../src/language/formatting/CLRSFormatter.js";
import { CLRSCorrectionPlanner } from "../src/language/corrections/index.js";
import { DiagramService } from "../frontend/src/services/DiagramService.js";
import { DiagramSourceEditService } from "../src/diagram/editing/DiagramSourceEditService.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import {
    createDiagramNodeEditIntent,
    createDiagramNodeEditorDraft,
    updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { createVisualizationMessage, decodeVisualizationMessage } from "../src/api/shared/webview.js";
import { build } from "../src/diagram/model/DiagramVisitor.js";
import { createDiagramPlaybackTrace, findDiagramExecutionNode } from "../src/diagram/execution/DiagramExecutionProjection.js";

/**
 * El editor y el diagrama conocen las cuatro formas del ciclo para de CLRS:
 * hasta, bajahasta y la cláusula opcional paso.
 */

function analyze(sourceCode) {
    return new DocumentAnalysisService({
        languageDiagnosticsService: new LanguageDiagnosticsService(),
        analyzeCost() {
            return null;
        }
    }).analyze({ key: "file:///paso.clrs", version: 1, sourceCode });
}

function json(path) {
    return JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
}

function applyLocatedEdits(source, edits) {
    const lines = source.split("\n");

    for (const edit of [...edits].sort((left, right) =>
        right.location.startLine - left.location.startLine ||
        right.location.startColumn - left.location.startColumn)) {
        const index = edit.location.startLine - 1;
        const line = lines[index];

        lines[index] =
            line.slice(0, edit.location.startColumn - 1) +
            edit.newText +
            line.slice(edit.location.endColumn);
    }

    return lines.join("\n");
}

function quickFixes(source) {
    return new CLRSCorrectionPlanner().planInequivocalCorrections({
        sourceCode: source,
        diagnostics: analyze(source).diagnostics
    });
}

function forNode(source, figure) {
    const result = new DiagramService().buildFromSource(source);

    assert.equal(result.ok, true);

    return getDiagramEntities(result.value.diagram).find(entity =>
        entity.identity?.entityType === "node" &&
        entity.identity?.figure === figure
    );
}

const wireEditIntent = intent => decodeVisualizationMessage("diagram", "webview_to_host",
    JSON.parse(JSON.stringify(createVisualizationMessage("diagram", "webview_to_host", {
        type: "diagram-edit", requestId: "paso-1", expectedDocumentVersion: 1, intent
    })))).intent;

function editFor(source, figure, field, value) {
    const draft = updateDiagramNodeEditorDraft(
        createDiagramNodeEditorDraft(forNode(source, figure)),
        field,
        value
    );
    const plan = new DiagramSourceEditService().plan({
        sourceCode: source,
        sourceOrigin: { startLine: 1, startColumn: 1 },
        documentVersion: 1,
        expectedDocumentVersion: 1,
        intent: wireEditIntent(createDiagramNodeEditIntent(draft))
    });

    return [...plan.edits]
        .sort((left, right) => right.startOffset - left.startOffset)
        .reduce((current, edit) =>
            current.slice(0, edit.startOffset) + edit.newText + current.slice(edit.endOffset), source);
}

test("el autocompletado y el hover explican paso, hasta y bajahasta", () => {
    const source = "para i = 1 hasta 9 paso 2\n    escribir(i)";
    const service = new LanguageIntelligenceService();
    const snapshot = analyze(source);
    const keywords = service
        .getCompletions({ sourceCode: "pa", snapshot, position: { line: 1, column: 3 } })
        .filter(item => item.kind === "keyword")
        .map(item => item.label);
    const hover = service.getHover({ sourceCode: source, snapshot, position: { line: 1, column: 21 } });

    assert.ok(keywords.includes("paso"));
    assert.ok(keywords.includes("bajahasta"));
    assert.ok(!keywords.includes("bajando"));
    assert.equal(hover.signature, "paso");
    assert.match(hover.documentation, /mayor que cero/u);
    assert.match(hover.documentation, /hasta o bajahasta/u);
});

test("paso no puede usarse como nuevo nombre al renombrar", () => {
    const source = "salto = 2\nescribir salto";

    assert.throws(
        () => new RenameService().planRename({
            snapshot: analyze(source),
            position: { line: 1, column: 1 },
            newName: "paso"
        }),
        error => error.code === "CLRS_RENAME_RESERVED_IDENTIFIER"
    );
});

test("el formateador separa la cláusula paso y conserva un signo unario", () => {
    const source = "salto = 2\npara  i=10   bajahasta 1   paso   -salto\n    escribir i\npara j=0 hasta 9 paso salto*2\n    escribir j\n";
    const formatted = new CLRSFormatter().format(source, {
        ast: parseSource(source).ast,
        tabSize: 4,
        insertSpaces: true
    });

    assert.equal(formatted, [
        "salto = 2",
        "para i = 10 bajahasta 1 paso -salto",
        "    escribir i",
        "para j = 0 hasta 9 paso salto * 2",
        "    escribir j",
        ""
    ].join("\n"));
});

test("la gramática TextMate resalta paso junto con hasta y bajahasta", () => {
    const grammar = json("extension/syntaxes/clrs.tmLanguage.json");
    const direction = grammar.repository.keywords.patterns
        .find(rule => rule.name === "keyword.control.loop.direction.clrs");
    const pattern = new RegExp(direction.match, "u");

    for (const word of ["hasta", "bajahasta", "paso"]) {
        assert.ok(pattern.test(`x ${word} y`), word);
    }
    assert.equal(pattern.test("pasos"), false);
    assert.equal(pattern.test("bajando"), false);
});

test("hay un fragmento por cada una de las cuatro formas y todos compilan", () => {
    const snippets = json("extension/snippets/clrs-core.code-snippets");
    const bodies = Object.fromEntries(
        ["Para Hasta", "Para Bajahasta", "Para Hasta Paso", "Para Bajahasta Paso"]
            .map(name => [name, snippets[name]])
    );

    assert.deepEqual(
        Object.values(bodies).map(snippet => snippet.prefix),
        ["para", "bajahasta", "parapaso", "bajahastapaso"]
    );

    for (const [name, snippet] of Object.entries(bodies)) {
        const source = snippet.body
            .join("\n")
            .replace(/\t/gu, "    ")
            .replace(/\$\{\d+:([^}]*)\}/gu, "$1")
            .replace(/\$\{\d+\}/gu, "escribir(i)");

        assert.doesNotThrow(() => parseSource(source), name);
        assert.deepEqual(analyze(source).diagnostics, [], name);
    }

    assert.match(bodies["Para Hasta Paso"].body[0], / hasta .* paso /u);
    assert.match(bodies["Para Bajahasta Paso"].body[0], / bajahasta .* paso /u);
});

test("los fragmentos GUI ya no insertan la palabra reservada paso", () => {
    const snippets = json("extension/snippets/clrs-gui.code-snippets");

    for (const name of ["EntradaNumerica", "Deslizador"]) {
        const body = snippets[name].body.join("\n");

        assert.doesNotMatch(body, /\bpaso\b/u, name);
        assert.match(body, /\$\{\d+:incremento\}/u, name);
    }
});

test("la corrección rápida convierte hasta con paso negativo en bajahasta con paso positivo", () => {
    const source = "para i = 10 hasta 1 paso -2  // baja\n    escribir(i)";
    const [plan] = quickFixes(source);

    assert.equal(plan.correctionId, "use-descending-step");
    assert.equal(plan.title, "Usar «bajahasta» con el paso positivo");
    assert.equal(plan.preferred, true);

    const fixed = applyLocatedEdits(source, plan.edits);

    assert.equal(fixed, "para i = 10 bajahasta 1 paso 2  // baja\n    escribir(i)");
    assert.deepEqual(analyze(fixed).diagnostics, []);
});

test("con bajahasta, la corrección rápida sólo quita el signo del paso", () => {
    const source = [
        "F(n)",
        "    para i = n bajahasta 0 paso -(0.5)",
        "        escribir(i)",
        "    retornar 0"
    ].join("\n");
    const [plan] = quickFixes(source);

    assert.equal(plan.correctionId, "use-positive-step");

    const fixed = applyLocatedEdits(source, plan.edits);

    assert.equal(fixed.split("\n")[1], "    para i = n bajahasta 0 paso 0.5");
    assert.deepEqual(analyze(fixed).diagnostics, []);
});

test("paso 0 o un paso que no es número no tienen corrección automática", () => {
    assert.deepEqual(quickFixes("para i = 1 hasta 3 paso 0\n    escribir(i)"), []);
    assert.deepEqual(quickFixes("para i = 1 hasta 3 paso \"a\"\n    escribir(i)"), []);
});

test("el diagrama muestra el paso escrito y lo ofrece en el editor del nodo", () => {
    const stepped = forNode("Principal()\n    para i = 0 hasta n paso 2 * k\n        escribir(i)", "for-to");
    const implicit = forNode("Principal()\n    para j = 9 bajahasta 0\n        escribir(j)", "for-downto");

    assert.equal(stepped.label, "Para i = 0 hasta n paso 2 * k");
    assert.deepEqual(stepped.identity.editor, {
        variable: "i",
        initialValue: "0",
        finalValue: "n",
        step: "2 * k"
    });
    assert.equal(implicit.label, "Para j = 9 bajahasta 0");
    assert.equal(implicit.identity.editor.step, "");

    const draft = createDiagramNodeEditorDraft(implicit);

    assert.deepEqual(draft.fields.map(field => [field.name, field.label, field.required]), [
        ["variable", "Variable", true],
        ["initialValue", "Inicialización", true],
        ["finalValue", "Bajahasta", true],
        ["step", "Paso", false]
    ]);
});

test("editar el paso desde el diagrama agrega, cambia o retira la cláusula", () => {
    const source = "Principal()\n    para i = 0 hasta 10\n        escribir(i)";
    const added = editFor(source, "for-to", "step", "3");

    assert.equal(added.split("\n")[1], "    para i = 0 hasta 10 paso 3");

    const changed = editFor(added, "for-to", "step", "k + 1");

    assert.equal(changed.split("\n")[1], "    para i = 0 hasta 10 paso k + 1");

    const removed = editFor(changed, "for-to", "step", "  ");

    assert.equal(removed.split("\n")[1], "    para i = 0 hasta 10");

    const descending = editFor(
        "Principal()\n    para j = 9 bajahasta 0\n        escribir(j)",
        "for-downto",
        "step",
        "2"
    );

    assert.equal(descending.split("\n")[1], "    para j = 9 bajahasta 0 paso 2");
});

test("el recorrido del diagrama con paso visita las figuras como sin paso", () => {
    // El runtime marca el inicio, la condición (en el límite) y el
    // incremento (en la expresión del paso, columna 29).
    const at = (index, startLine, startColumn) => ({ index, location: { startLine, startColumn } });
    const model = build(parseSource("para i = 4 bajahasta 1 paso 3\n    escribir i").ast);
    const trace = createDiagramPlaybackTrace(model, {
        traceId: "paso",
        status: "correct",
        steps: [at(0, 1, 10), at(1, 1, 22), at(2, 2, 5), at(3, 1, 29), at(4, 1, 22), at(5, 2, 5), at(6, 1, 29), at(7, 1, 22)]
    });

    assert.deepEqual(trace.steps.map(step => findDiagramExecutionNode(model, step)?.label), [
        "Inicio",
        "Para i = 4 bajahasta 1 paso 3",
        "i >= 1",
        "Salida i",
        "Para i = 4 bajahasta 1 paso 3",
        "i >= 1",
        "Salida i",
        "Para i = 4 bajahasta 1 paso 3",
        "i >= 1",
        "Fin"
    ]);
});
