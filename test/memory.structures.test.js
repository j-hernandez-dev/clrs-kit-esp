import assert from "node:assert/strict";
import test from "node:test";

import { DiagramExpressionVisitor } from "../src/diagram/model/DiagramExpressionVisitor.js";
import { getDiagramNodes } from "../src/diagram/model/DiagramLocations.js";
import { readDiagram } from "./support/DiagramReading.js";
import { main, MEM } from "./support/MemoryPrograms.js";
import { parseSource, planEdit } from "./support/ProgramReader.js";

/** Las estructuras de `clrs.lib.mem` en el diagrama. */

const NODE = "Nodo\n    clave: Entero32\n    siguiente: Puntero\n";

test("el diagrama muestra los campos y la estructura, y ninguna otra edición la cambia", () => {
    const sourceCode = `${MEM}${NODE}F(x)\n    (*x).clave = x.siguiente[0].clave\n    leer x.clave\n${main("escribir 1")}`;
    const labels = getDiagramNodes(readDiagram(sourceCode)).map(({ label }) => label);

    assert.deepEqual(labels.slice(0, 3), ["F(x)", "(*x).clave = x.siguiente[0].clave", "Entrada x.clave"]);
    assert.equal(labels.filter(label => /Nodo|Entero32/u.test(label)).length, 1);

    const { left } = parseSource("A[1].b.c[2][3].d = 1").ast.statements[0];

    assert.equal(new DiagramExpressionVisitor().visit(left), "A[1].b.c[2][3].d");

    const create = identifier => planEdit({
        sourceCode, wholeDocument: true, documentVersion: 1, expectedDocumentVersion: 1,
        intent: {
            schemaVersion: 1, operation: "create-function", identityId: "document:functions", figure: "function-declaration",
            values: { identifier, parameters: "" }
        }
    });

    assert.throws(() => create("Nodo"), /«Nodo» es una estructura\. La función necesita otro nombre\./u);
});
