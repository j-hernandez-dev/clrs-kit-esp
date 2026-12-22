import test from "node:test";
import assert from "node:assert/strict";

import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { summarizeComplexityCoverage } from "../src/complex/coverage/index.js";
import { ComplexityReportBuilder } from "../src/complex/report/ComplexityReportBuilder.js";
import { CompilationService } from "../src/compiler/services/CompilationService.js";
import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { withLibraries } from "./support/LibraryPrograms.js";

// Como en CLRS (`by`), el paso es una magnitud que el lenguaje garantiza
// mayor que cero en cada vuelta. Con esa garantía, un ciclo
// `para i = a hasta b paso k` da ⌊(b − a)/k⌋ + 1 vueltas aunque k sea
// simbólico, y un paso que depende del propio ciclo se analiza como el
// mientras equivalente.

function scenario(lines, which) {
    const { ast } = parseSource(withLibraries(lines.join("\n")));

    new SemanticAnalyzer().analyze(ast);

    const summary = summarizeComplexityCoverage({
        report: new CostAnalysisVisitor().costAnalysis(ast),
        functionName: "F",
        scenario: which
    });
    const details = summary.functions.find(item => item.name === "F").scenarios[which];

    return details.outcome === "exact" || details.outcome == null
        ? details.notation
        : `${details.notation} [${details.outcome}]`;
}

function both(lines) {
    return [scenario(lines, "best"), scenario(lines, "worst")];
}

function loop(parameters, header, body = "escribir i") {
    return [`F(${parameters})`, `    ${header}`, `        ${body}`];
}

function report(lines) {
    return new ComplexityReportBuilder().build(new CompilationService().analyzeSource(lines.join("\n")));
}

function strings(value, found = new Set(), seen = new WeakSet()) {
    if (typeof value === "string") {
        found.add(value);
    } else if (value != null && typeof value === "object" && !seen.has(value)) {
        seen.add(value);
        Object.values(value).forEach(child => strings(child, found, seen));
    }

    return found;
}

test("un paso constante conserva el orden lineal en las cuatro formas", () => {
    for (const header of [
        "para i = 1 hasta n",
        "para i = n bajahasta 1",
        "para i = 1 hasta n paso 2",
        "para i = n bajahasta 1 paso 3",
        "para i = 0 hasta n paso 0.5"
    ]) {
        assert.deepEqual(both(loop("n", header)), ["O(n)", "O(n)"], header);
    }
});

test("un paso guardado en una variable que el ciclo no cambia es constante", () => {
    assert.deepEqual(both([
        "F(n)",
        "    salto = 4",
        "    para i = 0 hasta n paso salto",
        "        escribir i"
    ]), ["O(n)", "O(n)"]);
});

test("un paso simbólico positivo da Θ(n/k + 1) en ambas direcciones", () => {
    assert.deepEqual(both(loop("n, k", "para i = 1 hasta n paso k")), ["O(n k^-1 + 1)", "O(n k^-1 + 1)"]);
    assert.deepEqual(both(loop("n, k", "para i = n bajahasta 1 paso k")), ["O(n k^-1 + 1)", "O(n k^-1 + 1)"]);
    assert.deepEqual(both(loop("n, k", "para i = 1 hasta n paso 2 * k")), ["O(n k^-1 + 1)", "O(n k^-1 + 1)"]);
});

test("ciclos anidados con paso simbólico suman n/k por cada vuelta externa", () => {
    assert.deepEqual(both([
        "F(n, k)",
        "    para i = 1 hasta n",
        "        para j = n bajahasta 1 paso k",
        "            escribir j"
    ]), ["O(n + n^2 k^-1)", "O(n + n^2 k^-1)"]);
    assert.deepEqual(both([
        "F(n, k)",
        "    para i = 1 hasta n",
        "        para j = i hasta n paso k",
        "            escribir j"
    ]), ["O(n + n^2 k^-1)", "O(n + n^2 k^-1)"]);
});

test("un paso igual al índice externo da la suma armónica Θ(n log n)", () => {
    assert.deepEqual(both([
        "F(n)",
        "    para i = 1 hasta n",
        "        para j = 1 hasta n paso i",
        "            escribir j"
    ]), ["O(n log n)", "O(n log n)"]);
});

test("un paso que usa la variable del ciclo la duplica y da Θ(log n)", () => {
    assert.deepEqual(both(loop("n", "para i = 1 hasta n paso i")), ["O(log n)", "O(log n)"]);
    assert.deepEqual(both(loop("n", "para i = 1 hasta n paso i + 1")), ["O(log n)", "O(log n)"]);
});

test("un paso del tamaño del límite da un número constante de vueltas", () => {
    assert.deepEqual(both(loop("n", "para i = 1 hasta n paso n")), ["O(1)", "O(1)"]);
    assert.deepEqual(both(loop("n", "para i = 0 hasta n paso Piso(n / 2) + 1")), ["O(1)", "O(1)"]);
});

test("un paso que el cuerpo cambia no se resuelve con su valor de entrada", () => {
    // Con k = 1 al entrar, tratar el paso como 1 daría Θ(n). En realidad k
    // se duplica y el ciclo da Θ(log n) vueltas: no se afirma un orden falso.
    const lines = [
        "F(n)",
        "    k = 1",
        "    para i = 1 hasta n paso k",
        "        escribir i",
        "        k = k * 2"
    ];

    assert.notDeepEqual(both(lines), ["O(n)", "O(n)"]);
    assert.deepEqual(both(lines), ["O(?) [unknown]", "O(?) [unknown]"]);
});

test("una salida temprana con paso simbólico conserva el mejor caso constante", () => {
    assert.deepEqual(both([
        "F(A[], k)",
        "    para i = 0 hasta Longitud(A) - 1 paso k",
        "        si A[i] == 0",
        "            retornar i",
        "    retornar -1"
    ]), ["O(1)", "O(n k^-1 + 1)"]);
});

test("el informe muestra el conteo exacto y explica que el índice avanza de k en k", () => {
    const texts = [...strings(report(loop("n, k", "para i = 1 hasta n paso k")))];

    assert.ok(
        texts.some(text => text.includes("floor((n - 1) / k) + 1")),
        "falta el conteo ⌊(n − 1)/k⌋ + 1"
    );
    assert.ok(texts.includes(
        "El paso k es mayor que cero en cada vuelta, como garantiza el lenguaje: el índice avanza de k en k hacia arriba."
    ));

    const descending = [...strings(report(loop("n, k", "para i = n bajahasta 1 paso 2 * k")))];

    assert.ok(descending.includes(
        "El paso (2k) es mayor que cero en cada vuelta, como garantiza el lenguaje: el índice avanza de (2k) en (2k) hacia abajo."
    ), descending.filter(text => text.includes("paso")).join("\n"));
});

// Semillas fijas. Para explorar más: generateRandomProgram(seed, { steps: true }).
test("los programas aleatorios con paso no contradicen al analizador", async () => {
    const { checkRandomProgram, generateRandomProgram } = await import("./support/RandomProgramDifferential.js");
    let stepped = 0;
    let claims = 0;

    for (let seed = 1; seed <= 20; seed += 1) {
        const program = generateRandomProgram(seed, { steps: true });
        const result = await checkRandomProgram(program);

        stepped += / paso /u.test(program.source) ? 1 : 0;
        claims += result.claims.length;
        assert.deepEqual(result.errors, [], `Error de ejecución en la semilla ${seed}:\n${program.source}`);
        assert.deepEqual(
            result.findings.map(finding =>
                `${finding.claim?.scenario ?? ""} ${finding.claim?.notation ?? ""} · ${finding.family}: ${finding.reason}`
            ),
            [],
            `Semilla ${seed}:\n${program.source}`
        );
    }

    assert.ok(stepped >= 10, `${stepped} programas con paso.`);
    assert.ok(claims >= 20, `${claims} afirmaciones contrastadas.`);
});
