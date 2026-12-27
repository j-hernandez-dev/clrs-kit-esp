import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_GENERATION_CONTEXT } from "../src/compiler/GenerationContext.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import { parseSource } from "../src/language/LanguageFrontend.js";

test("caracteriza expresiones, precedencia y operadores JavaScript", () => {
    const expression = firstAssignmentRight(
        "resultado = no (a == 2) o -3 ^ 2 > 0"
    );
    const generator = new JavaScriptGenerator();

    assert.equal(
        generator.expressionVisitor.visit(expression),
        "!(a === 2) || -(3 ** 2) > 0"
    );
});

test("caracteriza llamadas, booleanos y accesos multidimensionales", () => {
    const expression = firstAssignmentRight(
        "resultado = SUMA(A[i][j], VERDAD)"
    );
    const generator = new JavaScriptGenerator();

    assert.equal(
        generator.expressionVisitor.visit(expression),
        "await SUMA(readCell_clrs(A, [i, j], \"A\"), true)"
    );
});

test("transpila literales de arreglo vacíos, anidados y con expresiones", () => {
    const expression = firstAssignmentRight(
        "datos = [\"texto\", 1 + 2, [VERDAD, [], CALCULAR(3)]]"
    );
    const generator = new JavaScriptGenerator();

    assert.equal(
        generator.expressionVisitor.visit(expression),
        "[\"texto\", add_clrs(1, 2), [true, [], await CALCULAR(3)]]"
    );
});

test("caracteriza asignaciones escalares y de arreglos", () => {
    const ast = parseSource([
        "dato = 1",
        "A[2] = dato",
        "A[0][1] = 5"
    ].join("\n")).ast;
    const generator = new JavaScriptGenerator();

    assert.equal(
        generator.statementVisitor.visit(ast.statements[0]),
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(1, 1, 1, 8);\n` +
        "var dato = 1;\n"
    );
    assert.equal(
        generator.statementVisitor.visit(ast.statements[1]),
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(2, 1, 2, 11);\n` +
        `writeItem_${DEFAULT_GENERATION_CONTEXT.programKey}(A, 2, dato, "A");\n`
    );
    assert.equal(
        generator.statementVisitor.visit(ast.statements[2]),
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(3, 1, 3, 11);\n` +
        `writeCell_${DEFAULT_GENERATION_CONTEXT.programKey}(A, [0, 1], 5, "A");\n`
    );
});

test("caracteriza funciones, llamada automática y salida", () => {
    const ast = parseSource([
        "Principal()",
        "    escribir \"hola\", 1"
    ].join("\n")).ast;
    const generator = new JavaScriptGenerator();

    assert.equal(
        generator.statementVisitor.visit(ast.statements[0]),
        "async function Principal() {\n" +
        `\tconst $clrs$caller = currentRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}();\n` +
        `\truntimeIsObserved_${DEFAULT_GENERATION_CONTEXT.programKey} && enterRuntimeFrame_${DEFAULT_GENERATION_CONTEXT.programKey}("Principal", {"startLine":1,"startColumn":1,"endLine":2,"endColumn":22}, [], () => ({}));\n` +
        "\ttry {\n" +
        `\t\tsetRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(2, 5, 2, 22);\n` +
        `\t\twriteLine_${DEFAULT_GENERATION_CONTEXT.programKey}("hola", 1);\n` +
        `\t\treturn returnTo_${DEFAULT_GENERATION_CONTEXT.programKey}($clrs$caller, null);\n` +
        "\t} finally {\n" +
        `\t\truntimeIsObserved_${DEFAULT_GENERATION_CONTEXT.programKey} && leaveRuntimeFrame_${DEFAULT_GENERATION_CONTEXT.programKey}();\n` +
        "\t}\n" +
        "}\n" +
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(1, 1, 2, 22, false);\n` +
        "await Principal();\n"
    );
});

test("caracteriza condicionales, ciclos y retornos", () => {
    const ast = parseSource([
        "PRUEBA(a)",
        "    si a == 1",
        "        retornar a",
        "    sino",
        "        retornar 0",
        "    mientras a > 0",
        "        a = a - 1",
        "    para i = 0 hasta 2",
        "        escribir i"
    ].join("\n")).ast;
    const generator = new JavaScriptGenerator();
    const statements = ast.statements[0].body.statements;

    assert.equal(
        generator.statementVisitor.visit(statements[0]),
        `if ((setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(2, 8, 2, 13), a === 1)) {\n` +
        `\tsetRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(3, 9, 3, 18);\n` +
        `\treturn returnTo_${DEFAULT_GENERATION_CONTEXT.programKey}($clrs$caller, a);\n` +
        "\n}\n" +
        "else {\n" +
        `\tsetRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(5, 9, 5, 18);\n` +
        `\treturn returnTo_${DEFAULT_GENERATION_CONTEXT.programKey}($clrs$caller, 0);\n` +
        "\n}\n"
    );
    assert.equal(
        generator.statementVisitor.visit(statements[1]),
        `while ((setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(6, 14, 6, 18), a > 0)) {\n` +
        `\truntimeIsObserved_${DEFAULT_GENERATION_CONTEXT.programKey} && enterRuntimeBlock_${DEFAULT_GENERATION_CONTEXT.programKey}(["a"], () => ({"a": (() => { try { return a; } catch { return runtimeUnboundBinding_${DEFAULT_GENERATION_CONTEXT.programKey}; } })()}));\n` +
        `\tsetRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(7, 9, 7, 17);\n` +
        "\tvar a = a - 1;\n" +
        `\truntimeIsObserved_${DEFAULT_GENERATION_CONTEXT.programKey} && leaveRuntimeBlock_${DEFAULT_GENERATION_CONTEXT.programKey}();\n` +
        "\n}\n"
    );
    assert.equal(
        generator.statementVisitor.visit(statements[2]),
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(8, 14, 8, 14, false);\n` +
        `for (var i = 0; (setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(8, 22, 8, 22), i <= 2); ` +
        `i = (setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(8, 22, 8, 22, false), i + 1)) {\n` +
        `\tsetRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(9, 9, 9, 18);\n` +
        `\twriteLine_${DEFAULT_GENERATION_CONTEXT.programKey}(i);\n` +
        "\n}\n"
    );
});

test("caracteriza la lectura de una variable y de una posición", () => {
    const ast = parseSource("leer dato, A[i]").ast;
    const generator = new JavaScriptGenerator();

    assert.equal(
        generator.statementVisitor.visit(ast.statements[0]),
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(1, 1, 1, 15);\n` +
        `dato = await readValue_${DEFAULT_GENERATION_CONTEXT.programKey}();\n` +
        `writeItem_${DEFAULT_GENERATION_CONTEXT.programKey}(A, i, await readValue_${DEFAULT_GENERATION_CONTEXT.programKey}(), "A");\n`
    );
});

function firstAssignmentRight(sourceCode) {
    return parseSource(sourceCode).ast.statements[0].right;
}
