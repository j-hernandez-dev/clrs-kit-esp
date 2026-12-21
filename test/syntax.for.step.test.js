import test from "node:test";
import assert from "node:assert/strict";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { forLoopStep, isDescendingForLoop } from "../src/ast/statements/ForNode.js";
import { NodeTypes } from "../src/ast/core/NodeTypes.js";

/**
 * Las cuatro formas del ciclo para siguen a CLRS:
 * to → hasta, downto → bajahasta y by → paso.
 */

function firstStatement(lines) {
    return parseSource(lines.join("\n")).ast.statements[0];
}

function parseError(lines) {
    try {
        parseSource(lines.join("\n"));
    } catch (error) {
        return error;
    }
    assert.fail("se esperaba un error de sintaxis");
}

function shape(loop) {
    return {
        type: loop.type,
        explicitStep: loop.explicitStep,
        start: loop.initializer.right.value,
        comparison: loop.condition.operator,
        limit: loop.condition.right.value,
        arithmetic: loop.increment.right.operator,
        step: loop.increment.right.right.value,
        descending: isDescendingForLoop(loop)
    };
}

test("para … hasta conserva el paso implícito 1 hacia arriba", () => {
    const loop = firstStatement(["para i = 1 hasta 10", "    escribir(i)"]);

    assert.deepEqual(shape(loop), {
        type: NodeTypes.FOR_STATEMENT,
        explicitStep: false,
        start: 1,
        comparison: "<=",
        limit: 10,
        arithmetic: "+",
        step: 1,
        descending: false
    });
    assert.equal(forLoopStep(loop), null);
});

test("para … bajahasta conserva el paso implícito 1 hacia abajo", () => {
    const loop = firstStatement(["para i = 10 bajahasta 1", "    escribir(i)"]);

    assert.deepEqual(shape(loop), {
        type: NodeTypes.FOR_STATEMENT,
        explicitStep: false,
        start: 10,
        comparison: ">=",
        limit: 1,
        arithmetic: "-",
        step: 1,
        descending: true
    });
    assert.equal(forLoopStep(loop), null);
});

test("para … hasta … paso suma el paso escrito", () => {
    const loop = firstStatement(["para i = 1 hasta 10 paso 3", "    escribir(i)"]);

    assert.deepEqual(shape(loop), {
        type: NodeTypes.FOR_STATEMENT,
        explicitStep: true,
        start: 1,
        comparison: "<=",
        limit: 10,
        arithmetic: "+",
        step: 3,
        descending: false
    });
    assert.equal(forLoopStep(loop), loop.increment.right.right);
});

test("para … bajahasta … paso resta el paso escrito", () => {
    const loop = firstStatement(["para i = 10 bajahasta 1 paso 3", "    escribir(i)"]);

    assert.deepEqual(shape(loop), {
        type: NodeTypes.FOR_STATEMENT,
        explicitStep: true,
        start: 10,
        comparison: ">=",
        limit: 1,
        arithmetic: "-",
        step: 3,
        descending: true
    });
    assert.equal(forLoopStep(loop), loop.increment.right.right);
});

test("el paso admite cualquier expresión y conserva su ubicación", () => {
    const loop = firstStatement(["para i = 0 hasta n paso n / 2", "    escribir(i)"]);
    const step = forLoopStep(loop);

    assert.equal(step.type, NodeTypes.BINARY_EXPRESSION);
    assert.equal(step.operator, "/");
    assert.equal(step.location.startLine, 1);
    assert.equal(step.location.startColumn, 25);
    // El incremento sintético se ubica en el paso escrito, no en el límite.
    assert.equal(loop.increment.location.startLine, 1);
    assert.equal(loop.increment.location.startColumn, 25);
    assert.equal(loop.condition.location.startColumn, 18);
});

test("un paso 1 escrito sigue siendo explícito", () => {
    const loop = firstStatement(["para i = 1 hasta 4 paso 1", "    escribir(i)"]);

    assert.equal(loop.explicitStep, true);
    assert.equal(forLoopStep(loop).value, 1);
});

test("el paso del AST no aparece duplicado fuera del incremento", () => {
    const loop = firstStatement(["para i = 1 hasta 10 paso 2", "    escribir(i)"]);
    const step = forLoopStep(loop);
    const owners = [];

    (function visit(value, path) {
        if (!value || typeof value !== "object") {
            return;
        }
        if (value === step) {
            owners.push(path);
            return;
        }
        for (const [key, child] of Object.entries(value)) {
            visit(child, `${path}.${key}`);
        }
    })(loop, "para");

    assert.deepEqual(owners, ["para.increment.right.right"]);
});

test("forLoopStep funciona con una copia plana del AST", () => {
    const loop = structuredClone(firstStatement(["para i = 9 bajahasta 0 paso 4", "    escribir(i)"]));

    assert.equal(forLoopStep(loop).value, 4);
    assert.equal(isDescendingForLoop(loop), true);
});

test("los ciclos anidados conservan cada uno su paso", () => {
    const outer = firstStatement([
        "para i = 0 hasta 10 paso 5",
        "    para j = 10 bajahasta 0",
        "        escribir(i + j)"
    ]);
    const inner = outer.body.statements[0];

    assert.equal(forLoopStep(outer).value, 5);
    assert.equal(forLoopStep(inner), null);
    assert.equal(isDescendingForLoop(inner), true);
});

test("bajando ya no es parte del lenguaje y da el error de sintaxis normal", () => {
    const error = parseError(["para i = 10 bajando 1", "    escribir(i)"]);

    assert.equal(error.code, "CLRS_PARSER_ERROR");
    assert.match(error.message, /\[hasta\]/u);
    assert.match(error.message, /\[bajahasta\]/u);
    assert.match(error.message, /«bajando»/u);
});

test("paso es palabra reservada y no puede nombrar una variable", () => {
    const error = parseError(["paso = 3"]);

    assert.equal(error.code, "CLRS_PARSER_ERROR");
    assert.match(error.message, /«paso»/u);
});

test("bajahasta es una sola palabra y no se separa en baja y hasta", () => {
    const error = parseError(["bajahasta = 3"]);

    assert.equal(error.code, "CLRS_PARSER_ERROR");
    assert.match(error.message, /«bajahasta»/u);
});

test("los nombres que sólo contienen paso o bajahasta siguen siendo identificadores", () => {
    const statement = firstStatement(["pasos = 3"]);
    const other = firstStatement(["bajahastas = 3"]);

    assert.equal(statement.left.name, "pasos");
    assert.equal(other.left.name, "bajahastas");
});

test("el paso va al final del encabezado, después del límite", () => {
    const error = parseError(["para i = 1 paso 2 hasta 10", "    escribir(i)"]);

    assert.equal(error.code, "CLRS_PARSER_ERROR");
    assert.match(error.message, /«paso»/u);
});

test("paso sin expresión es un error de sintaxis", () => {
    const error = parseError(["para i = 1 hasta 10 paso", "    escribir(i)"]);

    assert.equal(error.code, "CLRS_PARSER_ERROR");
});
