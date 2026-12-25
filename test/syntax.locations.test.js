import test from "node:test";
import assert from "node:assert/strict";

import { complexityReferenceCatalog } from "./fixtures/complexity-reference-catalog.js";
import { parseSource } from "../src/language/LanguageFrontend.js";

/** El texto que abarca una ubicación. */
function textAt(lines, { startLine, startColumn, endLine, endColumn }) {
    return startLine === endLine
        ? lines[startLine - 1].slice(startColumn - 1, endColumn)
        : [
            lines[startLine - 1].slice(startColumn - 1),
            ...lines.slice(startLine, endLine - 1),
            lines[endLine - 1].slice(0, endColumn)
        ].join("\n");
}

test("cada instrucción ocupa su texto, de la primera a la última letra", () => {
    const statements = [
        "escribir 1, x + 22",
        "leer x, datos[0]",
        "x = Doble(1, 2) * 3",
        "datos[0][1 + 1] = 5",
        "Doble(x, -x)",
        "x = [1,\n    2] // nota",
        "si x == 1\n    x = 2 + 3\n    escribir x\nsino si x == 2\n    x = 4\nsino\n    x = 5 + 5",
        "mientras x > 0\n    si x > 1\n        x = x - 1",
        "para i = 0 + 1 hasta x - 1 paso 1 + 1\n    escribir i, x",
        "Sumar(a, b)\n    retornar a + b"
    ];
    // Con líneas vacías y comentarios entre ellas: no son de ninguna.
    const source = `${statements.join("\n\n// nota\n")}\n\n`;
    const lines = source.split("\n");
    const { ast } = parseSource(source);

    assert.deepEqual(
        ast.statements.map(statement => textAt(lines, statement.location)),
        statements.map(text => text.replace(" // nota", ""))
    );

    const [loop] = ast.statements.filter(statement => statement.type === "ForStatement");
    assert.deepEqual(
        [loop.initializer.right, loop.condition.right, loop.increment.right.right].map(node => textAt(lines, node.location)),
        ["0 + 1", "x - 1", "1 + 1"]
    );
    assert.deepEqual(textAt(lines, loop.initializer.location), "0 + 1");
});

const TEXT_OF_NODE = Object.freeze({
    Identifier: (text, node) => text === node.name,
    NumberLiteral: (text, node) => Number(text) === node.value,
    ScientificLiteral: (text, node) => Number(text) === node.value,
    StringLiteral: (text, node) => text === `"${node.value}"`,
    ArrayExpression: text => /^\[[^]*\]$/u.test(text),
    GroupExpression: text => /^\([^]*\)$/u.test(text),
    FunctionCall: (text, node) => text.startsWith(`${node.identifier.name}(`) && text.endsWith(")"),
    Access: (text, node) => text.startsWith(node.identifier.name) && text.endsWith("]"),
    BinaryExpression: (text, node, at) => text.startsWith(at(node.left)) && text.endsWith(at(node.right)),
    LogicalExpression: (text, node, at) => text.startsWith(at(node.left)) && text.endsWith(at(node.right)),
    UnaryExpression: (text, node, at) => text.startsWith(node.operator) && text.endsWith(at(node.operand)),
    LogicalNot: (text, node, at) => text.startsWith("no") && text.endsWith(at(node.operand))
});

test("cada expresión de los programas de referencia ocupa su texto", () => {
    let checked = 0;

    for (const { id, source } of complexityReferenceCatalog) {
        const lines = source.split("\n");
        const at = node => textAt(lines, node.location);
        const visit = node => {
            if (TEXT_OF_NODE[node.type] != null) {
                assert.ok(TEXT_OF_NODE[node.type](at(node), node, at), `${id}: ${node.type} «${at(node)}»`);
                checked += 1;
            }

            // El ciclo «para» guarda además su condición y su incremento, que no se escriben.
            const children = node.type === "ForStatement" ? [node.initializer.right, node.condition.right, node.body] : Object.values(node);
            children.flat().filter(child => child?.type != null).forEach(visit);
        };

        visit(parseSource(source).ast);
    }

    assert.ok(checked > 2000, String(checked));
});
