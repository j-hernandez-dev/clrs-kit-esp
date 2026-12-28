/**
 * NodeTypes.js
 * ==================================
 * NODE TYPES
 * ==================================
 */

export const NodeTypes = Object.freeze({

    /**
     * =========================
     * CORE
     * =========================
     */
    PROGRAM: "Program",
    BLOCK: "Block",
    INCLUDE: "Include",

    /**
     * =========================
     * EXPRESSIONS
     * =========================
     */
    IDENTIFIER: "Identifier",
    LOGICAL_EXPRESSION: "LogicalExpression",
    BINARY_EXPRESSION: "BinaryExpression",
    LOGICAL_NOT: "LogicalNot",
    FUNCTION_CALL: "FunctionCall",
    GROUP_EXPRESSION: "GroupExpression",
    ARRAY_EXPRESSION: "ArrayExpression",
    ACCESS: "Access",
    UNARY: "UnaryExpression",
    DEREFERENCE: "Dereference",
    FIELD_ACCESS: "FieldAccess",
    FIELD_NAME: "FieldName",
    METHOD_CALL: "MethodCall",

    /**
     * =========================
     * STATEMENTS
     * =========================
     */
    ASSIGNMENT: "Assignment",
    IF_STATEMENT: "IfStatement",
    WHILE_STATEMENT: "WhileStatement",
    FOR_STATEMENT: "ForStatement",
    RETURN_STATEMENT: "ReturnStatement",
    READ_STATEMENT: "ReadStatement",
    WRITE_STATEMENT: "WriteStatement",

    /**
     * =========================
     * DECLARATIONS
     * =========================
     */
    FUNCTION_DECLARATION: "FunctionDeclaration",
    PARAMETER: "Parameter",
    METHOD_HEADER: "MethodHeader",
    STRUCTURE_DECLARATION: "StructureDeclaration",
    STRUCTURE_FIELD: "StructureField",

    /**
     * =========================
     * LITERAL TYPES
     * =========================
     */
    NUMBER_LITERAL: "NumberLiteral",
    SCIENTIFIC_LITERAL: "ScientificLiteral",
    STRING_LITERAL: "StringLiteral",
    BOOLEAN_LITERAL: "BooleanLiteral",
    NULL_LITERAL: "NullLiteral"
});
