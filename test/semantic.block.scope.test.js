import test from "node:test";
import assert from "node:assert/strict";

import { createSemanticModel } from "../src/semantic/createSemanticModel.js";
import { SemanticScopeType } from "../src/semantic/SemanticScope.js";
import { parseSource } from "./support/ProgramReader.js";

function analyze(lines) {
    const ast = parseSource(lines.join("\n")).ast;

    return { ast, model: createSemanticModel(ast) };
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

test("la variable de control del para pertenece al ciclo", () => {
    const { ast, model } = analyze(["para i = 1 hasta 3", "    escribir i"]);
    const loop = ast.statements[0];
    const symbol = model.getSymbol(loop.initializer.left);

    assert.equal(symbol.scope.type, SemanticScopeType.BLOCK);
    assert.equal(symbol.scope.parent, model.globalScope);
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
