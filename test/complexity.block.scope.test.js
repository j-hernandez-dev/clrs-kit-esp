import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { withLibraries } from "./support/LibraryPrograms.js";

// El analizador razona por nombre. Con ámbito de bloque, dos bloques hermanos
// pueden declarar variables distintas con el mismo nombre; cada una se asigna
// antes de usarse, así que un programa válido se comporta igual que con el
// ámbito por función y sus cotas no cambian.

function scenario(lines, which) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    const summary = summarizeComplexityCoverage({
        report: new CostAnalysisVisitor().costAnalysis(ast),
        functionName: "F",
        scenario: which
    });
    const details = summary.functions.find(item => item.name === "F").scenarios[which];

    return { outcome: details.outcome, notation: details.notation };
}

function both(lines) {
    return [scenario(lines, "best").notation, scenario(lines, "worst").notation];
}

test("variables homónimas de ramas hermanas no mezclan sus límites", () => {
    assert.deepEqual(both([
        "F(A[])",
        "    si Longitud(A) > 10",
        "        k = Longitud(A)",
        "        para j = 1 hasta k",
        "            escribir j",
        "    sino",
        "        k = 3",
        "        para j = 1 hasta k",
        "            escribir j",
        "    retornar 0"
    ]), ["O(n)", "O(n)"]);
});

test("una variable declarada en cada vuelta conserva el costo del ciclo", () => {
    assert.deepEqual(both([
        "F(A[])",
        "    para i = 0 hasta Longitud(A) - 1",
        "        avance = 0",
        "        mientras avance < 3",
        "            avance = avance + 1",
        "    retornar 0"
    ]), ["O(n)", "O(n)"]);
});

test("ciclos hermanos con la misma variable de control son independientes", () => {
    assert.deepEqual(both([
        "F(A[])",
        "    para i = 0 hasta Longitud(A) - 1",
        "        escribir i",
        "    para i = 0 hasta Longitud(A) - 1",
        "        para j = 0 hasta i",
        "            escribir j",
        "    retornar 0"
    ]), ["O(n^2)", "O(n^2)"]);
});

test("un para que reutiliza una variable existente conserva su valor final", () => {
    // Tras el ciclo, i vale n; el mientras la reduce a la mitad: n + log n.
    assert.deepEqual(both([
        "F(A[])",
        "    i = 0",
        "    para i = 0 hasta Longitud(A) - 1",
        "        escribir i",
        "    mientras i > 0",
        "        i = Piso(i / 2)",
        "    retornar i"
    ]), ["O(n)", "O(n)"]);
});
