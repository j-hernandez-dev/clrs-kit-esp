import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_GENERATION_CONTEXT } from "../src/compiler/GenerationContext.js";
import {
    CompilationArtifact
} from "../src/compiler/CompilationArtifact.js";
import {
    CompilationService
} from "../src/compiler/services/CompilationService.js";
import {
    SemanticError
} from "../src/errors/SemanticError.js";
import {
    formatLanguageError
} from "../src/errors/ErrorFormatter.js";
import {
    parseSource
} from "../src/language/LanguageFrontend.js";
import {
    SemanticAnalyzer
} from "../src/semantic/SemanticAnalyzer.js";
import {
    SemanticScopeType
} from "../src/semantic/SemanticScope.js";

test("una variable asignada dentro de un bloque sólo existe en ese bloque", () => {
    const ast = parseSource([
        "Principal()",
        "    si VERDAD",
        "        dato = 1",
        "        escribir dato",
        "    escribir dato"
    ].join("\n")).ast;
    let thrown;

    try {
        new SemanticAnalyzer().analyze(ast);
    } catch (error) {
        thrown = error;
    }

    assert.ok(thrown instanceof SemanticError);
    assert.equal(thrown.code, "CLRS_VARIABLE_OUT_OF_SCOPE");
    assert.deepEqual(
        [thrown.location.startLine, thrown.location.startColumn],
        [5, 14]
    );

    const valid = parseSource([
        "Principal()",
        "    si VERDAD",
        "        dato = 1",
        "        escribir dato"
    ].join("\n")).ast;
    const model = new SemanticAnalyzer().analyze(valid);
    const block = valid.statements[0].body.statements[0].thenBlock;
    const [declaration, write] = block.statements;
    const symbol = model.getSymbol(declaration.left);

    assert.equal(model.getSymbol(write.expressions[0]), symbol);
    assert.equal(symbol.scope.type, SemanticScopeType.BLOCK);
    assert.notEqual(
        model.getScope(valid.statements[0].body),
        model.getScope(block)
    );
});

test("una función que asigna el nombre de una global no puede leerlo antes de asignarlo", () => {
    const ast = parseSource([
        "dato = 1",
        "Cambia()",
        "    escribir dato",
        "    dato = 2"
    ].join("\n")).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error =>
            error instanceof SemanticError &&
            error.code === "CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT" &&
            /es una variable local/u.test(error.message) &&
            error.location.startLine === 3
    );

    const local = parseSource([
        "dato = 1",
        "Cambia()",
        "    dato = 2",
        "    escribir dato"
    ].join("\n")).ast;
    const model = new SemanticAnalyzer().analyze(local);
    const globalSymbol = model.getSymbol(local.statements[0].left);
    const [assignment, write] = local.statements[1].body.statements;
    const localSymbol = model.getSymbol(assignment.left);

    assert.notEqual(localSymbol, globalSymbol);
    assert.equal(model.getSymbol(write.expressions[0]), localSymbol);
});

test("las funciones tienen hoisting y conservan la flexibilidad de argumentos de JavaScript", () => {
    const ast = parseSource([
        "Principal()",
        "    resultado = SUMA(1)",
        "SUMA(a, b)",
        "    retornar a + b"
    ].join("\n")).ast;
    const model =
        new SemanticAnalyzer().analyze(ast);
    const call =
        ast.statements[0].body.statements[0].right;
    const declaration = ast.statements[1];

    assert.equal(
        model.getSymbol(call.identifier),
        model.getSymbol(declaration.identifier)
    );
});

test("la semántica resuelve referencias dentro de literales de arreglo anidados", () => {
    const ast = parseSource([
        "TRANSFORMAR(valor)",
        "    retornar valor + 1",
        "",
        "Principal()",
        "    base = 2",
        "    datos = [base, TRANSFORMAR(base), [base]]"
    ].join("\n")).ast;
    const model =
        new SemanticAnalyzer().analyze(ast);
    const transform = ast.statements[0];
    const main = ast.statements[1];
    const baseAssignment =
        main.body.statements[0];
    const arrayExpression =
        main.body.statements[1].right;
    const directReference =
        arrayExpression.elements[0];
    const call = arrayExpression.elements[1];
    const nestedReference =
        arrayExpression.elements[2].elements[0];
    const baseSymbol =
        model.getSymbol(baseAssignment.left);

    assert.equal(
        model.getSymbol(directReference),
        baseSymbol
    );
    assert.equal(
        model.getSymbol(call.arguments[0]),
        baseSymbol
    );
    assert.equal(
        model.getSymbol(nestedReference),
        baseSymbol
    );
    assert.equal(
        model.getSymbol(call.identifier),
        model.getSymbol(transform.identifier)
    );
    assert.equal(
        model.getScope(arrayExpression),
        model.getScope(baseAssignment)
    );
});

test("la semántica localiza identificadores indefinidos dentro de arreglos anidados", () => {
    const ast = parseSource([
        "Principal()",
        "    datos = [1, [fantasma]]"
    ].join("\n")).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error => {
            assert.ok(error instanceof SemanticError);
            assert.equal(
                error.code,
                "CLRS_UNDEFINED_IDENTIFIER"
            );
            assert.equal(
                error.message,
                "El identificador «fantasma» no está definido."
            );
            assert.equal(error.location.startLine, 2);
            assert.equal(error.location.startColumn, 18);

            return true;
        }
    );
});

test("rechaza la redeclaración de una función con ubicación precisa", () => {
    const ast = parseSource([
        "CALCULO()",
        "    retornar 1",
        "CALCULO()",
        "    retornar 2"
    ].join("\n")).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error => {
            assert.ok(error instanceof SemanticError);
            assert.equal(
                error.code,
                "CLRS_DUPLICATE_FUNCTION"
            );
            assert.equal(
                error.message,
                "La función «CALCULO» ya fue declarada."
            );
            assert.equal(error.location.startLine, 3);
            assert.equal(
                error.diagnostics[0].identifier,
                "CALCULO"
            );

            return true;
        }
    );
});

test("la biblioteca incluida y los globales JavaScript están disponibles", () => {
    const ast = parseSource([
        "incluir \"clrs.lib.std\"",
        "Principal()",
        "    absoluto = Absoluto(-1)",
        "    numero = Number(\"2\")"
    ].join("\n")).ast;

    assert.doesNotThrow(
        () => new SemanticAnalyzer().analyze(ast)
    );
});

test("un identificador no declarado produce un error semántico en español y con ubicación", () => {
    const ast = parseSource([
        "Principal()",
        "    escribir fantasma"
    ].join("\n")).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error => {
            assert.ok(error instanceof SemanticError);
            assert.equal(error.phase, "semantic");
            assert.equal(
                error.code,
                "CLRS_UNDEFINED_IDENTIFIER"
            );
            assert.equal(error.location.startLine, 2);
            assert.equal(error.location.startColumn, 14);
            assert.equal(
                error.message,
                "El identificador «fantasma» no está definido."
            );

            return true;
        }
    );
});

test("leer requiere una variable ya asignada y visible", () => {
    const invalidAST =
        parseSource("leer dato").ast;
    const laterAST = parseSource([
        "Principal()",
        "    leer dato",
        "    dato = 1"
    ].join("\n")).ast;
    const validAST = parseSource([
        "Principal()",
        "    dato = 0",
        "    leer dato"
    ].join("\n")).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(laterAST),
        error =>
            error instanceof SemanticError &&
            error.code === "CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT"
    );

    assert.throws(
        () =>
            new SemanticAnalyzer().analyze(
                invalidAST
            ),
        error =>
            error instanceof SemanticError &&
            error.code ===
                "CLRS_UNDEFINED_IDENTIFIER"
    );
    assert.doesNotThrow(
        () =>
            new SemanticAnalyzer().analyze(
                validAST
            )
    );
});

test("retornar fuera de una función es un error semántico estructurado", () => {
    const ast = parseSource(
        "retornar 1"
    ).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error =>
            error instanceof SemanticError &&
            error.code ===
                "CLRS_RETURN_OUTSIDE_FUNCTION" &&
            error.location.startLine === 1
    );
});

test("varios errores semánticos se agregan como diagnósticos", () => {
    const ast = parseSource(
        "escribir uno, dos"
    ).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error => {
            assert.ok(error instanceof SemanticError);
            assert.equal(
                error.code,
                "CLRS_SEMANTIC_ANALYSIS_ERROR"
            );
            assert.equal(error.diagnostics.length, 2);
            assert.deepEqual(
                error.diagnostics.map(
                    diagnostic =>
                        diagnostic.identifier
                ),
                ["uno", "dos"]
            );

            return true;
        }
    );
});

test("los errores semánticos se informan en el orden del archivo", () => {
    const ast = parseSource([
        "F(n)", "    escribir a", "    G()", "        escribir b", "    escribir c",
        "escribir d", "H()", "    escribir e"
    ].join("\n")).ast;
    const { errors } = new SemanticAnalyzer().collect(ast);

    assert.deepEqual(errors.map(error => error.diagnostics[0].identifier), ["a", "b", "c", "d", "e"]);
});

test("el formateador conserva todos los diagnósticos de un error agregado", () => {
    const ast = parseSource(
        "escribir uno, dos"
    ).ast;

    assert.throws(
        () => new SemanticAnalyzer().analyze(ast),
        error => {
            const formatted =
                formatLanguageError(error);

            assert.match(
                formatted,
                /«uno» no está definido/
            );
            assert.match(
                formatted,
                /«dos» no está definido/
            );

            return true;
        }
    );
});

test("CompilationService devuelve errores semánticos sin escribir artefactos", async () => {
    const writtenArtifacts = [];
    const service = new CompilationService({
        fileEmitter: {
            async writeArtifact(artifact) {
                writtenArtifacts.push(artifact);
                return artifact;
            }
        }
    });
    const result =
        await service.tryCompileSource(
            "escribir ausente",
            "algoritmo.clrs"
        );

    assert.equal(result.ok, false);
    assert.equal(result.value, null);
    assert.ok(
        result.errors[0] instanceof SemanticError
    );
    assert.equal(
        result.errors[0].code,
        "CLRS_UNDEFINED_IDENTIFIER"
    );
    assert.deepEqual(writtenArtifacts, []);
});

test("la integración semántica proyecta bindings seguros al JavaScript", async () => {
    const service = new CompilationService({
        fileEmitter: {
            async writeArtifact(artifact) {
                return artifact;
            }
        }
    });
    const artifact =
        await service.compileSource(
            "dato = 1",
            "algoritmo.clrs"
        );

    assert.ok(
        artifact instanceof CompilationArtifact
    );
    assert.equal(
        artifact.userCode,
        `registerRuntimeGlobals_${DEFAULT_GENERATION_CONTEXT.programKey}(() => ({"dato": (() => { try { return $clrs$0$v$6461746f; } catch { return runtimeUnboundBinding_${DEFAULT_GENERATION_CONTEXT.programKey}; } })()}));\n` +
        `setRuntimeLocation_${DEFAULT_GENERATION_CONTEXT.programKey}(1, 1, 1, 8);\n` +
        "let $clrs$0$v$6461746f;\n" +
        "$clrs$0$v$6461746f = 1;\n"
    );
});
