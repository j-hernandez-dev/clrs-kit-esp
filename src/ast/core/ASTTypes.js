/**
 * Contrato documental del AST de CLRS.
 *
 * Este módulo no contiene comportamiento en tiempo de ejecución. Sus typedefs
 * constituyen el contrato compartido por transpilación, costo y diagramas.
 */

/**
 * @typedef {Object} SourceLocation
 * @property {number} startLine
 * @property {number} startColumn
 * @property {number} endLine
 * @property {number} endColumn
 * @property {string} [sourceId] Archivo de origen cuando el programa reúne varios.
 */

/**
 * @typedef {Object} ASTNodeBase
 * @property {string} type
 * @property {SourceLocation|null} location
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "Identifier",
 *   name: string
 * }} IdentifierNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "NumberLiteral"|"ScientificLiteral"|"StringLiteral"|"BooleanLiteral"|"NullLiteral",
 *   value: number|string|boolean
 * }} LiteralNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "BinaryExpression"|"LogicalExpression",
 *   operator: string,
 *   left: ASTExpression,
 *   right: ASTExpression
 * }} BinaryLikeNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "UnaryExpression"|"LogicalNot",
 *   operator: string,
 *   operand: ASTExpression
 * }} UnaryLikeNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "GroupExpression",
 *   expression: ASTExpression
 * }} GroupExpressionNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "FunctionCall",
 *   identifier: IdentifierNode,
 *   arguments: ASTExpression[]
 * }} FunctionCallNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "ArrayExpression",
 *   elements: ASTExpression[]
 * }} ArrayExpressionNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "Access",
 *   identifier: IdentifierNode,
 *   indexes: ASTExpression[]
 * }} AccessNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "Dereference",
 *   pointer: ASTExpression
 * }} DereferenceNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "FieldName",
 *   name: string
 * }} FieldNameNode
 */

/**
 * `indexes` son los de un campo que apunta a otro bloque: `pila.datos[0]`.
 *
 * @typedef {ASTNodeBase & {
 *   type: "FieldAccess",
 *   object: ASTExpression,
 *   field: FieldNameNode,
 *   indexes: ASTExpression[]
 * }} FieldAccessNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "MethodCall",
 *   object: ASTExpression,
 *   method: FieldNameNode,
 *   arguments: ASTExpression[]
 * }} MethodCallNode
 */

/**
 * @typedef {
 *   IdentifierNode |
 *   LiteralNode |
 *   BinaryLikeNode |
 *   UnaryLikeNode |
 *   GroupExpressionNode |
 *   FunctionCallNode |
 *   ArrayExpressionNode |
 *   AccessNode |
 *   DereferenceNode |
 *   FieldAccessNode |
 *   MethodCallNode
 * } ASTExpression
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "Block",
 *   statements: ASTStatement[]
 * }} BlockNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "Assignment",
 *   left: IdentifierNode|AccessNode|DereferenceNode|FieldAccessNode,
 *   right: ASTExpression
 * }} AssignmentNode
 */

/**
 * @typedef {Object} ElseIfBranch
 * @property {ASTExpression} condition
 * @property {BlockNode} block
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "IfStatement",
 *   condition: ASTExpression,
 *   thenBlock: BlockNode,
 *   elseIfBranches: ElseIfBranch[],
 *   elseBlock: BlockNode|null
 * }} IfNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "WhileStatement",
 *   condition: ASTExpression,
 *   body: BlockNode
 * }} WhileNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "ForStatement",
 *   initializer: AssignmentNode,
 *   condition: ASTExpression,
 *   increment: AssignmentNode,
 *   body: BlockNode
 * }} ForNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "ReturnStatement",
 *   expression: ASTExpression
 * }} ReturnNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "ReadStatement",
 *   identifiers: (IdentifierNode|AccessNode|DereferenceNode|FieldAccessNode)[]
 * }} ReadNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "WriteStatement",
 *   expressions: ASTExpression[]
 * }} WriteNode
 */

/**
 * Una dimensión `null` representa `[]` en un parámetro de arreglo.
 *
 * @typedef {ASTNodeBase & {
 *   type: "Parameter",
 *   identifier: IdentifierNode,
 *   dimensions: (ASTExpression|null)[]
 * }} ParameterNode
 */

/**
 * `receiver` es `este`, que no se escribe.
 *
 * @typedef {ASTNodeBase & {
 *   type: "MethodHeader",
 *   structure: IdentifierNode,
 *   name: FieldNameNode,
 *   receiver: ParameterNode
 * }} MethodHeaderNode
 */

/**
 * `method`: de qué estructura es, si es un método.
 *
 * @typedef {ASTNodeBase & {
 *   type: "FunctionDeclaration",
 *   identifier: IdentifierNode,
 *   parameters: ParameterNode[],
 *   body: BlockNode,
 *   method?: MethodHeaderNode|null
 * }} FunctionDeclarationNode
 */

/**
 * @typedef {
 *   AssignmentNode |
 *   IfNode |
 *   WhileNode |
 *   ForNode |
 *   ReturnNode |
 *   ReadNode |
 *   WriteNode |
 *   FunctionCallNode |
 *   MethodCallNode |
 *   FunctionDeclarationNode
 * } ASTStatement
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "StructureField",
 *   field: FieldNameNode,
 *   valueType: IdentifierNode
 * }} StructureFieldNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "StructureDeclaration",
 *   identifier: IdentifierNode,
 *   fields: StructureFieldNode[]
 * }} StructureDeclarationNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "Program",
 *   statements: ASTStatement[],
 *   includes?: IncludeNode[],
 *   structures?: StructureDeclarationNode[]
 * }} ProgramNode
 */

/**
 * @typedef {ASTNodeBase & {
 *   type: "Include",
 *   path: LiteralNode & { type: "StringLiteral", value: string }
 * }} IncludeNode
 */

/**
 * @typedef {
 *   ProgramNode |
 *   IncludeNode |
 *   BlockNode |
 *   ASTExpression |
 *   ASTStatement |
 *   ParameterNode |
 *   MethodHeaderNode |
 *   FieldNameNode |
 *   StructureFieldNode |
 *   StructureDeclarationNode
 * } ASTNode
 */

export {};
