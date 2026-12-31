import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { complexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { presentCostLines } from "../src/complex/report/CostLinePresentation.js";
import { isolateFunctionNames } from "../src/complex/FunctionNameIsolation.js";
import { INTERNAL_NAME_MARK } from "../src/complex/algebra/InternalNameMark.js";
import { parseSource } from "./support/ProgramReader.js";

function costReport(lines) {
    return new CostAnalysisVisitor().costAnalysis(parseSource(lines.join("\n")).ast);
}

function orders(lines) {
    const { functions } = complexityReportBuilder.build(costReport(lines));
    return Object.fromEntries(functions.map(item =>
        [item.name, [item.best.conclusion?.notation, item.worst.conclusion?.notation]]));
}

const LOOP = [
    "RECORRE(A[])",
    "    para i = 0 hasta Longitud(A) - 1",
    "        escribir i"
];

test("una Longitud propia fija las vueltas por su cuerpo y no por la biblioteca", () => {
    assert.deepEqual(orders(LOOP).RECORRE, ["Θ(n)", "Θ(n)"]);
    assert.deepEqual(orders([...LOOP, "Longitud(A[])", "    retornar 5"]).RECORRE, ["Θ(1)", "Θ(1)"]);
});

test("el costo y los efectos de una función propia son los de su cuerpo", () => {
    const copies = [
        "REPITE(A[])",
        "    para i = 0 hasta Longitud(A) - 1",
        "        B = Copiar(A)"
    ];
    assert.deepEqual(orders(copies).REPITE, ["Θ(n^2)", "Θ(n^2)"]);
    assert.deepEqual(orders([...copies, "Copiar(A[])", "    retornar A"]).REPITE, ["Θ(n)", "Θ(n)"]);

    // La Agregar incorporada alarga el arreglo dentro del ciclo; la propia no
    // lo modifica, así que el límite del ciclo sigue siendo estable.
    const growth = [
        "LLENA(A[])",
        "    para i = 0 hasta Longitud(A) - 1",
        "        Agregar(A, i)"
    ];
    assert.notDeepEqual(orders(growth).LLENA, ["Θ(n)", "Θ(n)"]);
    assert.deepEqual(orders([...growth, "Agregar(A[], x)", "    retornar x"]).LLENA, ["Θ(n)", "Θ(n)"]);
});

test("el informe y el editor muestran el nombre escrito, sin la marca interna", () => {
    const lines = [...LOOP, "Longitud(A[])", "    retornar 5", "Principal()", "    RECORRE([1, 2])"];
    const report = costReport(lines);
    const built = complexityReportBuilder.build(report);
    const presented = presentCostLines(report);

    assert.equal(JSON.stringify(built).includes(INTERNAL_NAME_MARK), false);
    assert.equal(JSON.stringify(presented).includes(INTERNAL_NAME_MARK), false);
    assert.ok(built.functions.some(item => item.name === "Longitud" && item.id === "TLongitud"));
    assert.match(built.functions.find(item => item.name === "RECORRE").best.original.text, /TLongitud\(A\)/u);
});

test("sin colisiones el análisis usa el mismo programa", () => {
    const { ast } = parseSource(LOOP.join("\n"));
    assert.equal(isolateFunctionNames(ast), ast);

    const shadowed = parseSource([...LOOP, "Longitud(A[])", "    retornar 5"].join("\n")).ast;
    const copy = isolateFunctionNames(shadowed);
    assert.notEqual(copy, shadowed);
    assert.equal(shadowed.statements[1].identifier.name, "Longitud", "El AST del documento no cambia.");
    assert.equal(copy.statements[1].identifier.name, INTERNAL_NAME_MARK + "Longitud");
    assert.deepEqual(copy.statements[1].location, shadowed.statements[1].location);
});
