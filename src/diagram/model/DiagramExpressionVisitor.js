import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
    DiagramGenerationError
} from "../../errors/DiagramGenerationError.js";
import {
    DiagramASTVisitor
} from "./DiagramASTVisitor.js";

/** Escribe las expresiones del árbol como código CLRS. */
export class DiagramExpressionVisitor
    extends DiagramASTVisitor {

    #sourceLines = null;

    /**
     * @param {{ sourceCode?: string|null }} [options] el texto del árbol, para que
     *   un número se vea como se escribió: el árbol sólo guarda su valor
     */
    constructor({ sourceCode = null } = {}) {
        super();

        this.sourceCode = sourceCode;
        this.registerHandlers({
            [NodeTypes.IDENTIFIER]:
                this.identifier,
            [NodeTypes.PARAMETER]:
                this.parameter,
            [NodeTypes.NUMBER_LITERAL]:
                this.number,
            [NodeTypes.SCIENTIFIC_LITERAL]:
                this.number,
            [NodeTypes.STRING_LITERAL]:
                this.literal,
            [NodeTypes.BOOLEAN_LITERAL]:
                this.literal,
            [NodeTypes.NULL_LITERAL]:
                this.literal,
            [NodeTypes.ARRAY_EXPRESSION]:
                this.arrayExpression,
            [NodeTypes.BINARY_EXPRESSION]:
                this.binary,
            [NodeTypes.LOGICAL_EXPRESSION]:
                this.logical,
            [NodeTypes.LOGICAL_NOT]:
                this.logicalNot,
            [NodeTypes.UNARY]:
                this.unary,
            [NodeTypes.GROUP_EXPRESSION]:
                this.group,
            [NodeTypes.FUNCTION_CALL]:
                this.functionCall,
            [NodeTypes.ACCESS]:
                this.access,
            [NodeTypes.DEREFERENCE]:
                this.dereference,
            [NodeTypes.FIELD_ACCESS]:
                this.fieldAccess,
            [NodeTypes.METHOD_CALL]:
                this.methodCall
        });
    }

    identifier(expression) {
        return expression.name;
    }

    parameter({ identifier, dimensions }) {
        return identifier.name + "[]".repeat(dimensions?.length ?? 0);
    }

    /** `1e3` o `0.10`, y no 1000 o 0.1. */
    number({ value, location }) {
        if (this.sourceCode == null || location == null) {
            return String(value);
        }

        this.#sourceLines ??= this.sourceCode.split("\n");

        const written = this.#sourceLines[location.startLine - 1]
            ?.slice(location.startColumn - 1, location.endColumn);

        // Un árbol cambiado por quien lo entrega ya no dice lo mismo que su texto.
        return written && Number(written) === value ? written : String(value);
    }

    literal(expression) {
        return this.getLiteral(expression);
    }

    arrayExpression(expression) {
        return (
            "[" +
            (expression.elements ?? [])
                .map(element =>
                    this.visit(element)
                )
                .join(", ") +
            "]"
        );
    }

    binary(expression) {
        return (
            this.visit(expression.left) +
            " " +
            expression.operator +
            " " +
            this.visit(expression.right)
        );
    }

    logical(expression) {
        const operator =
            expression.operator === "&&"
                ? "y"
                : "o";

        return (
            this.visit(expression.left) +
            " " +
            operator +
            " " +
            this.visit(expression.right)
        );
    }

    logicalNot(expression) {
        return (
            "no " +
            this.visit(expression.operand)
        );
    }

    unary(expression) {
        return (
            expression.operator +
            this.visit(expression.operand)
        );
    }

    dereference(expression) {
        return "*" + this.visit(expression.pointer);
    }

    group(expression) {
        return (
            "(" +
            this.visit(expression.expression) +
            ")"
        );
    }

    functionCall(expression) {
        if (!expression.identifier) {
            throw DiagramGenerationError
                .invalidStructure(
                    "The function call does not have an identifier.",
                    expression,
                    "CLRS_INVALID_DIAGRAM_FUNCTION_CALL"
                );
        }

        const args =
            (expression.arguments ?? [])
                .map(argument =>
                    this.visit(argument)
                )
                .join(", ");

        return (
            `${expression.identifier.name}(${args})`
        );
    }

    access(expression) {
        if (!expression.identifier) {
            throw DiagramGenerationError
                .invalidStructure(
                    "The access does not have an identifier.",
                    expression,
                    "CLRS_INVALID_DIAGRAM_ACCESS"
                );
        }

        return expression.identifier.name + this.positions(expression.indexes ?? []);
    }

    fieldAccess({ object, field, indexes }) {
        return `${this.visit(object)}.${field.name}` + this.positions(indexes);
    }

    methodCall({ object, method, arguments: values }) {
        return `${this.visit(object)}.${method.name}(${values.map(value => this.visit(value)).join(", ")})`;
    }

    positions(indexes) {
        return indexes.map(index => `[${this.visit(index)}]`).join("");
    }

    getLiteral(literal) {
        switch (literal.type) {
            case NodeTypes.STRING_LITERAL:
                return `"${literal.value}"`;

            case NodeTypes.BOOLEAN_LITERAL:
                return (
                    literal.value === true ||
                    literal.value === "TRUE" ||
                    literal.value === "VERDAD"
                        ? "VERDAD"
                        : "FALSO"
                );

            case NodeTypes.NULL_LITERAL:
                return "NULO";

            default:
                return String(literal.value);
        }
    }
}
