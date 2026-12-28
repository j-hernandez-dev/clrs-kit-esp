// ASTFactory.js

import { LiteralNode } from "../expressions/LiteralNode.js";
import { IdentifierNode } from "../expressions/IdentifierNode.js";
import { BinaryExpressionNode } from "../expressions/BinaryExpressionNode.js";
import { LogicalExpressionNode } from "../expressions/LogicalExpressionNode.js";
import { LogicalNotNode } from "../expressions/LogicalNotNode.js";
import { FunctionCallNode } from "../expressions/FunctionCallNode.js";
import { GroupExpressionNode } from "../expressions/GroupExpressionNode.js";
import { AccessNode } from "../expressions/AccessNode.js";
import { UnaryNode } from "../expressions/UnaryNode.js";
import { DereferenceNode } from "../expressions/DereferenceNode.js";
import { FieldAccessNode, FieldNameNode } from "../expressions/FieldAccessNode.js";
import { MethodCallNode } from "../expressions/MethodCallNode.js";
import { ArrayExpressionNode } from "../expressions/ArrayExpressionNode.js";

import { ProgramNode } from "../core/ProgramNode.js";
import { IncludeNode } from "../core/IncludeNode.js";

import { AssignmentNode } from "../statements/AssignmentNode.js";
import { BlockNode } from "../statements/BlockNode.js";
import { IfNode } from "../statements/IfNode.js";
import { WhileNode } from "../statements/WhileNode.js";
import { ForNode } from "../statements/ForNode.js";
import { ReturnNode } from "../statements/ReturnNode.js";
import { ReadNode } from "../statements/ReadNode.js";
import { WriteNode } from "../statements/WriteNode.js";

import { FunctionDeclarationNode } from "../declarations/FunctionDeclarationNode.js";
import { MethodHeaderNode } from "../declarations/MethodHeaderNode.js";
import { ParameterNode } from "../declarations/ParameterNode.js";
import { StructureDeclarationNode, StructureFieldNode } from "../declarations/StructureDeclarationNode.js";


export class ASTFactory {

    // =========================
    // CORE
    // =========================

    /**
     * @param {any[]} statements
     * @param {any} location
     */
    static program(statements = [], location, includes = [], structures = []) {
        return new ProgramNode(statements, location, includes, structures);
    }

    /**
     * @param {any} path Literal de cadena con la ruta.
     * @param {any} location
     */
    static include(path, location) {
        return new IncludeNode(path, location);
    }

    // =========================
    // EXPRESSIONS
    // =========================

    /**
     * @param {any} literalType
     * @param {any} dataType
     * @param {any} value
     * @param {any} location
     */
    static literal(literalType, value, location) {
        return new LiteralNode(literalType, value, location);
    }

    /**
     * @param {any} name
     * @param {any} location
     */
    static identifier(name, location) {
        return new IdentifierNode(name, location);
    }

    /**
     * @param {any} operator
     * @param {any} left
     * @param {any} right
     * @param {any} location
     */
    static binary(operator, left, right, location) {
        return new BinaryExpressionNode(operator, left, right, location);
    }

    /**
     * @param {any} operator
     * @param {any} left
     * @param {any} right
     * @param {any} location
     */
    static logical(operator, left, right, location) {
        return new LogicalExpressionNode(operator, left, right, location);
    }

    /**
     * @param {any} operator
     * @param {any} operand
     * @param {any} location
     */
    static logicalNot(operator, operand, location) {
        return new LogicalNotNode(operator, operand, location);
    }

    /**
     * @param {any} operator
     * @param {any} operand
     * @param {any} location
     */
    static unary(operator, operand, location) {
        return new UnaryNode(operator, operand, location);
    }

    /**
     * @param {any} pointer
     * @param {any} location
     */
    static dereference(pointer, location) {
        return new DereferenceNode(pointer, location);
    }

    /**
     * @param {any} identifier
     * @param {any[]} args
     * @param {any} location
     */
    static functionCall(identifier, args = [], location) {

        return new FunctionCallNode(
            identifier,
            args,
            location
        );
    }

    /**
     * @param {any} expression
     * @param {any} location
     */
    static group(expression, location) {
        return new GroupExpressionNode(expression, location);
    }

    /**
     * @param {any[]} elements
     * @param {any} location
     */
    static arrayExpression(elements = [], location) {
        return new ArrayExpressionNode(elements, location);
    }

    /**
     * @param {any} identifier
     * @param {any[]} indexes
     * @param {any} location
     */
    static access(identifier, indexes = [], location) {
        return new AccessNode(identifier, indexes, location);
    }

    /**
     * @param {any} object
     * @param {any} field
     * @param {any[]} indexes
     * @param {any} location
     */
    static fieldAccess(object, field, indexes = [], location) {
        return new FieldAccessNode(object, field, indexes, location);
    }

    /**
     * @param {string} name
     * @param {any} location
     */
    static methodHeader(structure, name, receiver, location) {
        return new MethodHeaderNode(structure, name, receiver, location);
    }
    static methodCall(object, method, args, location) {
        return new MethodCallNode(object, method, args, location);
    }
    static fieldName(name, location) {
        return new FieldNameNode(name, location);
    }

    // =========================
    // STATEMENTS
    // =========================

    /**
     * @param {any} left
     * @param {any} right
     * @param {any} location
     */
    static assignment(left, right, location) {
        return new AssignmentNode(left, right, location);
    }

    /**
     * @param {any[]} statements
     */
    static block(statements = [], location) {
        return new BlockNode(statements, location);
    }

    /**
     * @param {any} condition
     * @param {any} thenBlock
     * @param {any[]} elseIfBlocks
     * @param {any} elseBlock
     * @param {any} location
     */
    static if(condition, thenBlock, elseIfBlocks = [], elseBlock = null, location) {
        return new IfNode(condition, thenBlock, elseIfBlocks, elseBlock, location);
    }

    /**
     * @param {any} condition
     * @param {any} body
     * @param {any} location
     */
    static while(condition, body, location) {
        return new WhileNode(condition, body, location);
    }

    /**
     * @param {any} initializer
     * @param {any} condition
     * @param {any} increment
     * @param {any} body
     * @param {any} location
     * @param {boolean} [explicitStep]
     */
    static for(initializer, condition, increment, body, location, explicitStep = false) {
        return new ForNode(initializer, condition, increment, body, location, explicitStep);
    }

    /**
     * @param {any} expression
     * @param {any} location
     */
    static return(expression, location) {
        return new ReturnNode(expression, location);
    }

    /**
     * @param {any} identifiers
     * @param {any} location
     */
    static read(identifiers, location) {
        return new ReadNode(identifiers, location);
    }

    /**
     * @param {any} expressions
     * @param {any} location
     */
    static write(expressions, location) {
        return new WriteNode(expressions, location);
    }

    // =========================
    // DECLARATIONS
    // =========================

    /**
     * @param {any} identifier
     * @param {any} parameters
     * @param {any} returnType
     * @param {any} body
     * @param {any} location
     */
    static functionDeclaration(identifier, parameters, body, location, method = null) {

        const locationPar = identifier
            ? {
                startLine: identifier.startLine,
                endLine: identifier.endLine,
                startColumn: identifier.startColumn,
                endColumn: identifier.endColumn
            }
            : null;

        const fixedParams =
            parameters.map((/** @type {any} */ p) =>
                p instanceof ParameterNode
                    ? p
                    : ASTFactory.parameter(
                        p.identifier ?? p,
                        p.dimensions ?? [],
                        locationPar
                    )
            );

        return new FunctionDeclarationNode(
            identifier,
            fixedParams,
            body,
            location,
            method
        );
    }

    /**
     * @param {any} identifier
     * @param {any[]} dimensions
     * @param {any} type
     * @param {any} location
     */
    static parameter(identifier, dimensions = [], location) {
        return new ParameterNode(identifier, dimensions, location);
    }

    /**
     * @param {any} identifier
     * @param {any[]} fields
     * @param {any} location
     */
    static structureDeclaration(identifier, fields, location) {
        return new StructureDeclarationNode(identifier, fields, location);
    }

    /**
     * @param {any} field
     * @param {any} valueType
     * @param {any} location
     */
    static structureField(field, valueType, location) {
        return new StructureFieldNode(field, valueType, location);
    }
}
