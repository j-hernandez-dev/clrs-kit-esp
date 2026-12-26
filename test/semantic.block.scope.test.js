import test from "node:test";
import assert from "node:assert/strict";

import { parseSource } from "../src/language/LanguageFrontend.js";
import { SemanticAnalyzer } from "../src/semantic/SemanticAnalyzer.js";
import { SemanticScopeType } from "../src/semantic/SemanticScope.js";

function analyze(lines) {
    const ast = parseSource(lines.join("\n")).ast;

    return { ast, model: new SemanticAnalyzer().analyze(ast) };
}

function diagnosticsOf(lines) {
    const ast = parseSource(lines.join("\n")).ast;

    try {
        new SemanticAnalyzer().analyze(ast);
    } catch (error) {
        return (error.diagnostics ?? [error]).map(diagnostic => ({
            code: diagnostic.code,
            line: diagnostic.location?.startLine,
            column: diagnostic.location?.startColumn,
            message: diagnostic.message
        }));
    }

    return [];
}

function codesOf(lines) {
    return diagnosticsOf(lines).map(({ code, line }) => `${code}@${line}`);
}

test("asignar un nombre visible lo reasigna en lugar de declarar otro", () => {
    const { ast, model } = analyze([
        "total = 0",
        "si VERDAD",
        "    total = 2",
        "escribir total"
    ]);
    const [declaration, conditional, write] = ast.statements;
    const symbol = model.getSymbol(declaration.left);

    assert.equal(model.getSymbol(conditional.thenBlock.statements[0].left), symbol);
    assert.equal(model.getSymbol(write.expressions[0]), symbol);
    assert.equal(symbol.scope.type, SemanticScopeType.GLOBAL);
});

test("leer una variable antes de su primera asignación es un error", () => {
    assert.deepEqual(codesOf(["escribir x", "x = 1"]), ["CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT@1"]);
    assert.deepEqual(codesOf(["x = x + 1"]), ["CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT@1"]);
    assert.deepEqual(codesOf(["escribir B[0]", "B = [1]"]), ["CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT@1"]);
});

test("una variable de un bloque no es visible fuera de él", () => {
    for (const block of [
        ["si VERDAD", "    r = 1"],
        ["si FALSO", "    escribir 0", "sino", "    r = 1"],
        ["n = 0", "mientras n < 1", "    r = 1", "    n = n + 1"]
    ]) {
        const [diagnostic] = diagnosticsOf([...block, "escribir r"]);

        assert.equal(diagnostic.code, "CLRS_VARIABLE_OUT_OF_SCOPE", block.join(" | "));
        assert.match(diagnostic.message, /sólo existe dentro del bloque donde se asignó/u);
    }
});

test("asignar en todas las ramas no extiende la variable fuera del si", () => {
    assert.deepEqual(
        codesOf(["c = VERDAD", "si c", "    r = 1", "sino", "    r = 2", "escribir r"]),
        ["CLRS_VARIABLE_OUT_OF_SCOPE@6"]
    );
    assert.deepEqual(
        codesOf(["c = VERDAD", "r = 0", "si c", "    r = 1", "sino", "    r = 2", "escribir r"]),
        []
    );
});

test("la variable de control del para pertenece al ciclo", () => {
    const [diagnostic] = diagnosticsOf(["para i = 1 hasta 3", "    escribir i", "escribir i"]);

    assert.equal(diagnostic.code, "CLRS_VARIABLE_OUT_OF_SCOPE");
    assert.equal(diagnostic.line, 3);
    assert.match(diagnostic.message, /ciclo «para»/u);

    const { ast, model } = analyze(["para i = 1 hasta 3", "    escribir i"]);
    const loop = ast.statements[0];
    const symbol = model.getSymbol(loop.initializer.left);

    assert.equal(symbol.scope.node, loop);
    assert.equal(symbol.scope.type, SemanticScopeType.BLOCK);
    assert.equal(model.getSymbol(loop.body.statements[0].expressions[0]), symbol);
});

test("un para reutiliza una variable que ya era visible y la conserva después", () => {
    const { ast, model } = analyze([
        "i = 0",
        "para i = 1 hasta 3",
        "    escribir i",
        "escribir i"
    ]);
    const symbol = model.getSymbol(ast.statements[0].left);

    assert.equal(model.getSymbol(ast.statements[1].initializer.left), symbol);
    assert.equal(model.getSymbol(ast.statements[2].expressions[0]), symbol);
});

test("bloques hermanos pueden reutilizar un nombre como variables distintas", () => {
    const { ast, model } = analyze([
        "para i = 1 hasta 3",
        "    escribir i",
        "para i = 1 hasta 2",
        "    escribir i"
    ]);
    const first = model.getSymbol(ast.statements[0].initializer.left);
    const second = model.getSymbol(ast.statements[1].initializer.left);

    assert.notEqual(first, second);
    assert.equal(first.name, second.name);
});

test("un valor de una iteración anterior no se puede leer antes de asignarlo en el bloque", () => {
    assert.deepEqual(
        codesOf([
            "c = 0",
            "mientras c < 2",
            "    si c > 0",
            "        escribir previo",
            "    previo = c",
            "    c = c + 1"
        ]),
        ["CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT@4"]
    );
});

test("una función asigna el nombre de una global como local y no puede leerlo antes", () => {
    const [diagnostic] = diagnosticsOf([
        "total = 5",
        "Sumar()",
        "    total = total + 1",
        "    retornar total",
        "escribir Sumar()"
    ]);

    assert.equal(diagnostic.code, "CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT");
    assert.equal(diagnostic.line, 3);
    assert.match(diagnostic.message, /es una variable local/u);
    assert.match(diagnostic.message, /no modifica la variable exterior/u);

    assert.deepEqual(
        codesOf([
            "total = 5",
            "F()",
            "    si VERDAD",
            "        total = 1",
            "    retornar total",
            "escribir F()"
        ]),
        ["CLRS_VARIABLE_OUT_OF_SCOPE@5"]
    );
});

test("una función lee las globales aunque se asignen después de su declaración", () => {
    const { ast, model } = analyze([
        "Ver()",
        "    retornar g",
        "g = 3",
        "escribir Ver()"
    ]);
    const read = ast.statements[0].body.statements[0].expression;

    assert.equal(model.getSymbol(read), model.getSymbol(ast.statements[1].left));
});

test("una variable de un bloque del programa no es global para las funciones", () => {
    assert.deepEqual(
        codesOf([
            "si VERDAD",
            "    oculto = 1",
            "Ver()",
            "    retornar oculto",
            "escribir Ver()"
        ]),
        ["CLRS_UNDEFINED_IDENTIFIER@4"]
    );
});

test("una función anidada ve las variables de su función exterior como un cierre", () => {
    const { ast, model } = analyze([
        "Externa()",
        "    Interna()",
        "        retornar valor",
        "    valor = 2",
        "    retornar Interna()",
        "escribir Externa()"
    ]);
    const outer = ast.statements[0];
    const inner = outer.body.statements[0];
    const read = inner.body.statements[0].expression;

    assert.equal(model.getSymbol(read), model.getSymbol(outer.body.statements[1].left));
});

test("las funciones se pueden llamar antes de su declaración", () => {
    assert.deepEqual(codesOf(["escribir F()", "F()", "    retornar 1"]), []);
});

test("leer exige una variable ya visible", () => {
    assert.deepEqual(codesOf(["leer z"]), ["CLRS_UNDEFINED_IDENTIFIER@1"]);
    assert.deepEqual(codesOf(["leer z", "z = 0"]), ["CLRS_VARIABLE_USED_BEFORE_ASSIGNMENT@1"]);
    assert.deepEqual(codesOf(["z = 0", "leer z"]), []);
});

test("los parámetros son visibles en toda la función y se pueden reasignar", () => {
    const { ast, model } = analyze([
        "Doble(n)",
        "    si n > 0",
        "        n = n * 2",
        "    retornar n",
        "escribir Doble(2)"
    ]);
    const declaration = ast.statements[0];
    const parameter = model.getSymbol(declaration.parameters[0].identifier);
    const reassignment = declaration.body.statements[0].thenBlock.statements[0];

    assert.equal(model.getSymbol(reassignment.left), parameter);
    assert.equal(model.getSymbol(declaration.body.statements[1].expression), parameter);
});

test("las referencias del modelo conservan el orden del código fuente", () => {
    const { model } = analyze([
        "Ver()",
        "    retornar g",
        "g = 3",
        "escribir Ver(), g"
    ]);
    const lines = model.references.map(reference => reference.node.location.startLine);

    assert.deepEqual(lines, [...lines].sort((left, right) => left - right));
});
