import assert from "node:assert/strict";
import test from "node:test";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { CostAnalysisVisitor } from "../src/complex/CostAnalysisVisitor.js";
import { createFunctionIR } from "../src/complex/ir/FunctionIR.js";
import { comparisonFor, semanticGuard } from "../src/complex/ir/SemanticExpression.js";
import { analyzeCoverageCase } from "./support/ComplexityAnalysis.js";
import { analyzeFunctionInputs } from "../src/complex/scenario/FunctionInputs.js";

function program(...lines) {
    return ["F(A[], n)", ...lines.map(line => "    " + line)].join("\n");
}

function declaration(...lines) {
    return parseSource(program(...lines)).ast.statements[0];
}

function freezeTree(node) {
    if (node && typeof node === "object") {
        Object.values(node).forEach(freezeTree);
        Object.freeze(node);
    }
    return node;
}

test("la IR conserva AST, líneas, llamadas, restricciones fuente y costos de temporales", () => {
    const source = program("base = (n >= Longitud(A))", "si base", "    retornar 0", "retornar A[n] + F(A, n + 1)");
    const ast = freezeTree(parseSource(source).ast);
    const original = JSON.stringify(ast);
    const fn = ast.statements[0];
    const [definition, branch, exit] = fn.body.statements;
    const call = exit.expression.right;
    const report = new CostAnalysisVisitor().costAnalysis(ast);
    const flow = report.controlFlowAnalysis.getFunction(fn);
    const guard = definition.right.expression;
    const site = flow.callSites.find(item => item.node === call);

    assert.equal(JSON.stringify(ast), original);
    assert.equal(flow.ir.guard(branch.condition), guard);
    assert.equal(flow.ir.temporaries[0].definition, definition);
    assert.equal(site.constraints[0].condition, branch.condition);
    assert.equal(site.constraints[0].guard, guard);
    assert.equal(report.recurrenceInputAnalysis.getCall(call).node, call);
    assert.equal(report.controlFlowAnalysis.getCallSite(call).node, call);
    assert.ok(report.controlFlowAnalysis.getBlock(branch));
    assert.equal(flow.callSites.filter(item => item.node === guard.right).length, 1);
    const cost = report.statementsCost[0];
    assert.ok(cost.recurrenceScenarioProfile.terminationProven);
    assert.deepEqual(cost.instructions[0].location, definition.location);
    assert.equal(cost.instructions[0].expression, "c + c");
    assert.equal(cost.instructions[1].location.startLine, 3);
    assert.deepEqual(Object.keys(report), ["statementsCost"]);
});

test("los neutros y la doble negación conservan la relación y el conteo de iteraciones", () => {
    for (const text of [
        "((i <= n))", "n >= (i)", "VERDAD y (n >= i)", "FALSO o (i <= n)",
        "no (no (i <= n))", "((n >= i) y VERDAD) o FALSO"
    ]) {
        const source = program("i = 1", "mientras " + text, "    i = i + 1", "retornar i");
        const { report, summary, termination } = analyzeCoverageCase({ source, scenario: "both", functionName: "F" });
        const [loop] = report.controlFlowAnalysis.getFunction("F").ir.loops;
        assert.equal(semanticGuard(loop.guard), loop.guard);
        assert.equal(loop.counting.operator, "<=", text);
        assert.equal(loop.counting.bound.name, "n", text);
        assert.equal(report.iterationAnalysis.get(loop.source).boundKind, "tight", text);
        assert.equal(termination, "terminates", text);
        for (const scenario of Object.values(summary.functions[0].scenarios)) {
            assert.equal(scenario.outcome, "exact", text);
            assert.equal(scenario.notation, "O(n)", text);
        }
    }
});

test("las identidades se aplican también a la definición de una guarda de uso único", () => {
    const source = program("limite = VERDAD y (n >= Longitud(A))", "base = limite",
        "si base", "    retornar 0", "retornar A[n] + F(A, n + 1)");
    const { report, termination } = analyzeCoverageCase({ source, functionName: "F", scenario: "both" });
    const flow = report.controlFlowAnalysis.getFunction("F");
    assert.equal(flow.ir.temporaries.length, 2);
    assert.equal(flow.ir.guard(flow.node.body.statements[2].condition).operator, ">=");
    assert.equal(termination, "terminates");
});

test("no se eliminan operandos con efectos, no se fuerza cortocircuito ni se aplican identidades numéricas", () => {
    for (const text of [
        "FALSO y (G(n) > 0)", "VERDAD o (G(n) > 0)", "(G(n) > 0) y FALSO",
        "G(n) > 0 y n > 0", "n > 0 o G(n) > 0", "no (n > 0)"
    ]) {
        const { condition } = declaration("si " + text, "    retornar n").body.statements[0];
        assert.equal(semanticGuard(condition), condition, text);
        assert.equal(comparisonFor(condition, "n"), null);
    }
    const { condition } = declaration("si (n + 0) > 1", "    retornar n").body.statements[0];
    assert.equal(comparisonFor(condition, "n"), null);
});

test("las copias contiguas sólo devueltas no invalidan el testigo ni desaparecen del costo", () => {
    const fn = declaration("B = (A)", "C = B", "retornar (C)");
    const ir = createFunctionIR(fn);
    assert.equal(ir.temporaries.length, 2);
    assert.ok(analyzeFunctionInputs(fn, ir).orderedArrays.has("A"));
    const report = new CostAnalysisVisitor().costAnalysis(parseSource(program("B = A", "C = B", "retornar C")).ast);
    assert.deepEqual(report.statementsCost[0].instructions.map(node => node.location.startLine), [2, 3, 4]);
});

test("parámetros, alias utilizados y lecturas fuera del bloque no son temporales transparentes", () => {
    for (const lines of [
        ["n = A", "retornar n"],
        ["B = A", "B[0] = n", "retornar B"],
        ["B = A", "escribir B", "retornar B"],
        ["B = A", "si n > 0", "    retornar B"],
        ["si n > 0", "    B = A", "retornar B"],
        ["B = A", "B = A", "retornar B"],
        ["B = A", "retornar G(B)"]
    ]) {
        const fn = declaration(...lines);
        const ir = createFunctionIR(fn);
        assert.ok(!ir.isReturnCopy(fn.body.statements[0]), lines.join("; "));
        assert.ok(!analyzeFunctionInputs(fn, ir).orderedArrays.has("A"), lines.join("; "));
    }
});

test("las guardas sólo leen temporales simples, de uso único e inmediatamente anterior", () => {
    for (const lines of [
        ["base = G(n)", "si base", "    retornar n"],
        ["base = n > 0", "n = n + 1", "si base", "    retornar n"],
        ["base = n > 0", "si base", "    retornar base"],
        ["base = n > 0", "mientras base", "    n = n - 1"]
    ]) {
        const fn = declaration(...lines);
        const guard = fn.body.statements.at(-1).condition;
        const ir = createFunctionIR(fn);
        assert.equal(ir.guard(guard), guard);
        assert.equal(ir.temporaries.length, 0);
    }
});

test("para y mientras exponen el mismo conteo en ambos sentidos sin sintetizar instrucciones", () => {
    for (const [start, direction, bound, operator, step] of [
        ["0", "hasta", "n", "<=", "+"], ["n", "bajahasta", "0", ">=", "-"]
    ]) {
        const counted = declaration("para i = " + start + " " + direction + " " + bound, "    c = i");
        const explicit = declaration("i = " + start, "mientras i " + operator + " (" + bound + ")",
            "    c = i", "    i = i " + step + " 1");
        const [a] = createFunctionIR(counted).loops;
        const [b] = createFunctionIR(explicit).loops;
        assert.equal(a.counting.operator, operator);
        assert.equal(b.counting.operator, operator);
        assert.equal(a.counting.variable, b.counting.variable);
        assert.equal(b.counting.initializer, explicit.body.statements[0]);
        assert.equal(b.counting.increment, b.source.body.statements.at(-1));
        assert.equal(a.counting.increment, a.source.increment);
    }
});

test("no se inventa un para si faltan inicio, estabilidad o paso único", () => {
    for (const lines of [
        ["mientras i <= n", "    i = i + 1"],
        ["i = 0", "mientras i <= n", "    i = i + 2"],
        ["i = 0", "mientras i <= n", "    i = i - 1"],
        ["i = 0", "mientras i <= n", "    i = i + 1", "    i = i + 1"],
        ["i = 0", "mientras i <= n", "    n = n + 1", "    i = i + 1"],
        ["i = 0", "mientras i <= G(n)", "    i = i + 1"],
        ["i = 0", "mientras i <= n", "    leer n", "    i = i + 1"],
        ["i = 0", "mientras i <= i + n", "    i = i + 1"]
    ]) {
        assert.equal(createFunctionIR(declaration(...lines)).loops[0].counting, null, lines.join("; "));
    }
});
