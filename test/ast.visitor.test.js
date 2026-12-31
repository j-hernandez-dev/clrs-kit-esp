import test from "node:test";
import assert from "node:assert/strict";

import { NodeTypes } from "../src/ast/core/NodeTypes.js";
import { ASTVisitor } from "../src/ast/visitors/ASTVisitor.js";
import {
    ASTVisitorError
} from "../src/ast/visitors/ASTVisitorError.js";
import {
    CostAnalysisVisitor
} from "../src/complex/CostAnalysisVisitor.js";
import {
    ComplexAnalysisError
} from "../src/errors/ComplexAnalysisError.js";
import { parseSource } from "./support/ProgramReader.js";

const location = Object.freeze({
    startLine: 1,
    startColumn: 1,
    endLine: 1,
    endColumn: 4
});

class LabelVisitor extends ASTVisitor {

    constructor() {
        super();

        this.registerHandlers({
            [NodeTypes.IDENTIFIER]:
                this.visitIdentifier,
            [NodeTypes.NUMBER_LITERAL]:
                this.visitNumber
        });
    }

    visitIdentifier(node, context) {
        return `${context.prefix}${node.name}`;
    }

    visitNumber(node, context) {
        return node.value * context.multiplier;
    }
}

test("cada nodo va a su método, con el contexto y en su orden", () => {
    assert.deepEqual(new LabelVisitor().visitMany([identifier("dato"), numberLiteral(4)], { prefix: "$", multiplier: 3 }), ["$dato", 12]);
});

test("un nodo sin método es un error de la extensión que dice dónde está", () => {
    const block = { type: NodeTypes.BLOCK, statements: [], location };

    for (const visitor of [new LabelVisitor(), new CostAnalysisVisitor()]) {
        assert.throws(() => visitor.visit(block), error => error instanceof ASTVisitorError && error.code === "CLRS_UNSUPPORTED_AST_NODE" &&
            error.audience === "developer" && error.location === location && /block/iu.test(error.message));
    }
    assert.throws(() => new LabelVisitor().visit(null), ASTVisitorError);
});

test("el análisis de costo da el informe de cada función", () => {
    const { ast } = parseSource([
        "Principal()",
        "    dato = 1",
        "    escribir dato"
    ].join("\n"));
    const visitor = new CostAnalysisVisitor();
    const report = visitor.costAnalysis(ast);

    assert.equal(report.statementsCost.length, 1);
    assert.equal(
        report.statementsCost[0].expression,
        "TPrincipal() = c + c"
    );
    assert.deepEqual(
        report.statementsCost[0].instructions.map(node => ({
            type: node.type,
            expression: node.expression
        })),
        [
            {
                type: NodeTypes.ASSIGNMENT,
                expression: "c"
            },
            {
                type: NodeTypes.WRITE_STATEMENT,
                expression: "c"
            }
        ]
    );
});

test("el análisis de costo necesita un programa completo", () => {
    const visitor = new CostAnalysisVisitor();

    assert.throws(
        () => visitor.costAnalysis(identifier("dato")),
        error =>
            error instanceof ComplexAnalysisError &&
            error.code === "CLRS_COST_ANALYSIS_ERROR"
    );
});

function identifier(name) {
    return {
        type: NodeTypes.IDENTIFIER,
        name,
        location
    };
}

function numberLiteral(value) {
    return {
        type: NodeTypes.NUMBER_LITERAL,
        value,
        location
    };
}
