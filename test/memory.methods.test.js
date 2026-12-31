import assert from "node:assert/strict";
import test from "node:test";

import {
    createDiagramNodeDeleteIntent, createDiagramNodeEditIntent, createDiagramNodeEditorDraft, updateDiagramNodeEditorDraft
} from "../frontend/src/editor/DiagramNodeEditorModel.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { getDiagramEntities } from "../src/diagram/model/DiagramEditableIdentity.js";
import { getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { createSemanticModel } from "../src/semantic/createSemanticModel.js";
import { applyIntent, openDiagram } from "./support/DiagramEditContrast.js";
import { MEM } from "./support/MemoryPrograms.js";
import { parseSource } from "./support/ProgramReader.js";

const snapshotOf = sourceCode => {
    const { ast } = parseSource(sourceCode);

    return { ok: true, sourceCode, ast, semanticModel: createSemanticModel(ast) };
};

const PERSON = `${MEM}Persona\n    edad: Entero32\n`;

const PROGRAM = `${PERSON}Persona.Cumplir(n)  // sube
    este.edad = este.edad + n
    este.Ver()
Persona.Ver()
    escribir este.edad
Principal()
    p = Reservar(Persona)
    p.Cumplir(2)
    p.Ver()
`;

test("el diagrama y la complejidad admiten los métodos", () => {
    const { capture, model } = openDiagram(PROGRAM);
    const edit = (label, values) => {
        const node = getDiagramEntities(model).find(item => item.label === label && item.identity.editable && !item.identity.readOnly);
        const intent = values === null ? createDiagramNodeDeleteIntent(node) : createDiagramNodeEditIntent(Object.entries(values)
            .reduce((draft, [name, value]) => updateDiagramNodeEditorDraft(draft, name, value), createDiagramNodeEditorDraft(node)));

        return applyIntent(PROGRAM, capture, intent);
    };
    const { ast, semanticModel } = snapshotOf(PROGRAM);
    const { functions } = complexityReportBuilder.build(new CostAnalysisVisitor().costAnalysis(ast, { semanticModel }));

    assert.deepEqual(getDiagramNodes(model).filter(({ type }) => type === "start" || type === "call").map(({ label }) => label),
        ["Persona.Cumplir(n)", "este.Ver()", "Persona.Ver()", "Principal()", "p.Cumplir(2)", "p.Ver()", "Inicio", "Principal()"]);
    assert.equal(edit("p.Cumplir(2)", { arguments: "5" }), PROGRAM.replace("p.Cumplir(2)", "p.Cumplir(5)"));
    assert.equal(edit("Persona.Cumplir(n)", { parameters: "n, m" }), PROGRAM.replace("Cumplir(n)", "Cumplir(n, m)"));
    assert.equal(edit("p.Ver()", null), PROGRAM.replace("    p.Ver()\n", ""));

    assert.deepEqual(functions.map(({ name, worst }) => [name, worst.conclusion.notation]),
        [["Persona.Cumplir", "Θ(1)"], ["Persona.Ver", "Θ(1)"], ["Principal", "Θ(1)"]]);
    assert.match(functions[2].worst.original.text, /TPersona\.Cumplir\(p, 2\)/u);
});
