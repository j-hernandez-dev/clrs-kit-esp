import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_GENERATION_CONTEXT } from "../src/compiler/GenerationContext.js";
import { NodeTypes } from "../src/ast/core/NodeTypes.js";
import { ASTVisitor } from "../src/ast/visitors/ASTVisitor.js";
import {
    ASTVisitorError
} from "../src/ast/visitors/ASTVisitorError.js";
import { TranspilerError } from "../src/errors/TranspilerError.js";
import {
    buildProgramRuntime
} from "../src/compiler/runtime/ProgramRuntimeSource.js";
import { JavaScriptGenerator } from "../src/compiler/JavaScriptGenerator.js";
import {
    JavaScriptExpressionVisitor
} from "../src/compiler/visitors/JavaScriptExpressionVisitor.js";
import {
    JavaScriptStatementVisitor
} from "../src/compiler/visitors/JavaScriptStatementVisitor.js";
import {
    RuntimeLocationInstrumentation
} from "../src/compiler/runtime/RuntimeLocationInstrumentation.js";
import { TestCoverageInstrumentation } from "../src/compiler/runtime/TestCoverageInstrumentation.js";
import { parseSource } from "../src/language/LanguageFrontend.js";

const location = Object.freeze({
    startLine: 1,
    startColumn: 1,
    endLine: 1,
    endColumn: 1
});

test("los visitors JavaScript separan expresiones e instrucciones", () => {
    const expressionVisitor =
        new JavaScriptExpressionVisitor();
    const statementVisitor =
        new JavaScriptStatementVisitor(
            expressionVisitor
        );

    assert.ok(expressionVisitor instanceof ASTVisitor);
    assert.ok(statementVisitor instanceof ASTVisitor);
    assert.equal(
        statementVisitor.expressionVisitor,
        expressionVisitor
    );

    assert.equal(
        expressionVisitor.supports(
            NodeTypes.BINARY_EXPRESSION
        ),
        true
    );
    assert.equal(
        expressionVisitor.supports(
            NodeTypes.ASSIGNMENT
        ),
        false
    );
    assert.equal(
        statementVisitor.supports(
            NodeTypes.ASSIGNMENT
        ),
        true
    );
    assert.equal(
        statementVisitor.supports(
            NodeTypes.BINARY_EXPRESSION
        ),
        false
    );
});

test("emitProgram produce solo código de usuario", () => {
    const { ast } = parseSource([
        "Principal()",
        "    escribir \"hola\""
    ].join("\n"));
    const generator = new JavaScriptGenerator();

    assert.equal(
        generator.emitProgram(ast),
        // No lee ni usa archivos: se ejecuta sin esperas.
        "function $clrs$0$f$5072696e636970616c() {\n" +
        `\tconst $clrs$caller = currentRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}();\n` +
        `\truntimeIsObserved_${DEFAULT_GENERATION_CONTEXT.programKey} && enterRuntimeFrame_${DEFAULT_GENERATION_CONTEXT.programKey}("Principal", {"startLine":1,"startColumn":1,"endLine":2,"endColumn":19}, [], () => ({}));\n` +
        "\ttry {\n" +
        `\t\tsetRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(2, 5, 2, 19);\n` +
        `\t\twriteLine_${DEFAULT_GENERATION_CONTEXT.programKey}("hola");\n` +
        `\t\treturn returnTo_${DEFAULT_GENERATION_CONTEXT.programKey}($clrs$caller, null);\n` +
        "\t} finally {\n" +
        `\t\truntimeIsObserved_${DEFAULT_GENERATION_CONTEXT.programKey} && leaveRuntimeFrame_${DEFAULT_GENERATION_CONTEXT.programKey}();\n` +
        "\t}\n" +
        "}\n" +
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(1, 1, 2, 19, false);\n` +
        "$clrs$0$f$5072696e636970616c();\n"
    );
});

test("la cobertura cuenta con un número por punto, y sin nada que medir no emite nada", () => {
    const coverage = new TestCoverageInstrumentation({ programKey: "p", measures: value => value != null });

    assert.equal(coverage.markStatement(location), "countTestCoverage_p(0);\n");
    assert.equal(coverage.wrapBranch("operacion()", location), "countTestCondition_p(1, operacion())");
    // El mismo punto conserva su contador.
    assert.equal(coverage.markStatement(location), "countTestCoverage_p(0);\n");
    assert.equal(coverage.markStatement(null), "");
    assert.deepEqual(coverage.points.map(({ pointId, sourceIndex }) => [pointId, sourceIndex]),
        [["statement:1:1:1:1", null], ["branch:1:1:1:1", null]]);

    const none = new TestCoverageInstrumentation({ programKey: "p" });
    assert.deepEqual([none.markStatement(location), none.wrapLoop("a", location), none.points], ["", "a", []]);
});

test("la instrumentación conserva ubicaciones CLRS en statements y expresiones", () => {
    const runtimeLocations =
        new RuntimeLocationInstrumentation({
            markerName: "track"
        });

    assert.equal(
        runtimeLocations.mark(location),
        "track(1, 1, 1, 1);\n"
    );
    assert.equal(
        runtimeLocations.mark(
            location,
            { debug: false }
        ),
        "track(1, 1, 1, 1, false);\n"
    );
    assert.equal(
        runtimeLocations.wrap(
            "await OPERACION()",
            location
        ),
        "(track(1, 1, 1, 1), await OPERACION())"
    );
    assert.equal(
        runtimeLocations.mark(null),
        ""
    );
});

test("assembleProgram conserva exactamente runtime, usuario y cierre", () => {
    const { ast } = parseSource("dato = 1");
    const generator = new JavaScriptGenerator();
    const userCode = generator.emitProgram(ast);
    const { dependencies, library, endProgram } =
        buildProgramRuntime(
            undefined,
            { standardFunctions: [] }
        );

    assert.equal(
        generator.assembleProgram(ast),
        dependencies +
        library +
        userCode +
        endProgram
    );
});

test("el generador publica los puntos que instrumenta, y sólo al probar", () => {
    const { ast } = parseSource([
        "Principal()",
        "    dato = 0",
        "    si dato > 0",
        "        escribir dato",
        "    mientras dato < 2",
        "        dato = dato + 1"
    ].join("\n"));
    const measured = new JavaScriptGenerator()
        .generateTestProgram(ast, { functions: [], measures: () => true });
    const kinds = measured.coveragePoints
        .map(point => point.kind);

    // En el orden en que se emiten: el cuerpo va antes que su condición.
    assert.deepEqual(kinds, [
        "function",
        "statement",
        "statement",
        "branch",
        "statement",
        "loop"
    ]);

    // Cada punto tiene su contador; fuera de las pruebas no hay ninguno.
    assert.deepEqual(
        [...measured.generatedCode.matchAll(/countTestCo\w+_clrs\((\d+)/gu)].map(([, index]) => Number(index)).toSorted(),
        [0, 1, 2, 3, 4, 5]
    );
    assert.doesNotMatch(new JavaScriptGenerator().generate(ast).generatedCode, /coverage/iu);
});

test("el emisor de literales conserva las secuencias de escape específicas", () => {
    const generator = new JavaScriptGenerator();
    const literal = {
        type: NodeTypes.STRING_LITERAL,
        value: "línea 1\n\t\"línea 2\"\r\b",
        location
    };

    assert.equal(
        generator.expressionVisitor.getLiteral(literal),
        "\"línea 1\\n\\t\\\"línea 2\\\"\\r\\b\""
    );
});

test("nodos no soportados producen ASTVisitorError por capa", () => {
    const generator = new JavaScriptGenerator();

    assert.throws(
        () => generator.expressionVisitor.visit({
            type: NodeTypes.BLOCK,
            statements: [],
            location
        }),
        error =>
            error instanceof ASTVisitorError &&
            error.phase === "ast-visitor" &&
            error.code === "CLRS_UNSUPPORTED_AST_NODE" &&
            error.nodeType === NodeTypes.BLOCK
    );

    assert.throws(
        () => generator.statementVisitor.visit({
            type: NodeTypes.IDENTIFIER,
            name: "dato",
            location
        }),
        error =>
            error instanceof ASTVisitorError &&
            error.code === "CLRS_UNSUPPORTED_AST_NODE" &&
            error.nodeType === NodeTypes.IDENTIFIER
    );
});

test("el coordinador conserva errores de raíz como TranspilerError", () => {
    const generator = new JavaScriptGenerator();

    assert.throws(
        () => generator.emitProgram(null),
        error =>
            error instanceof TranspilerError &&
            error.code === "CLRS_TRANSPILER_ERROR"
    );

    assert.throws(
        () => generator.emitProgram({
            type: NodeTypes.IDENTIFIER,
            name: "dato",
            location
        }),
        error =>
            error instanceof TranspilerError &&
            error.code === "CLRS_TRANSPILER_ERROR"
    );
});

test("interpreta los escapes propios escritos en una cadena CLRS", () => {
    const generator = new JavaScriptGenerator();
    const { ast } = parseSource(
        String.raw`mensaje = "linea 1\n\t\"linea 2\"\r\b\q"`
    );
    const literal =
        ast.statements[0].right;
    const generatedLiteral =
        generator.expressionVisitor.getLiteral(literal);

    assert.equal(
        generatedLiteral,
        String.raw`"linea 1\n\t\"linea 2\"\r\b\\q"`
    );
    assert.equal(
        JSON.parse(generatedLiteral),
        "linea 1\n\t\"linea 2\"\r\b\\q"
    );
});
