import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
    ASTVisitor
} from "../../ast/visitors/ASTVisitor.js";
import {
    SemanticError
} from "../../errors/SemanticError.js";
import {
    evaluateLiteralStep,
    forLoopStep,
    isDescendingForLoop
} from "../../ast/statements/ForNode.js";
import {
    SemanticScopeType
} from "../SemanticScope.js";
import {
    SemanticSymbolKind
} from "../SemanticSymbol.js";

/**
 * Recorrido semántico único, en orden de evaluación, con ámbito de bloque.
 *
 * - Asignar un nombre que no es visible declara una variable en el bloque
 *   actual; asignar un nombre visible desde un bloque exterior de la misma
 *   función lo reasigna.
 * - Una variable es visible desde su declaración hasta el final de su bloque.
 * - La variable de control de un `para` pertenece al ciclo, salvo que el
 *   nombre ya fuera visible: entonces el ciclo la reutiliza.
 * - El programa y cada función forman una región. Los cuerpos de las
 *   funciones se recorren cuando termina su región exterior, de modo que ven
 *   el ámbito exterior completo, como un cierre. Un nombre que la función
 *   asigna es local en toda ella.
 */
export class SemanticBinder extends ASTVisitor {

    constructor(context) {
        super();

        this.context = context;
        this.region = null;

        this.registerHandlers({
            [NodeTypes.PROGRAM]:
                this.visitProgram,
            [NodeTypes.BLOCK]:
                this.visitBlock,
            [NodeTypes.ASSIGNMENT]:
                this.visitAssignment,
            [NodeTypes.IF_STATEMENT]:
                this.visitIf,
            [NodeTypes.WHILE_STATEMENT]:
                this.visitWhile,
            [NodeTypes.FOR_STATEMENT]:
                this.visitFor,
            [NodeTypes.RETURN_STATEMENT]:
                this.visitReturn,
            [NodeTypes.READ_STATEMENT]:
                this.visitRead,
            [NodeTypes.WRITE_STATEMENT]:
                this.visitWrite,
            [NodeTypes.FUNCTION_DECLARATION]:
                this.visitFunctionDeclaration,
            [NodeTypes.ARRAY_DECLARATION]:
                this.visitArrayDeclaration,
            [NodeTypes.DECLARATION_ITEM]:
                this.visitArrayDeclaration,
            [NodeTypes.FUNCTION_CALL]:
                this.visitFunctionCall,
            [NodeTypes.ACCESS]:
                this.visitAccess,
            [NodeTypes.BINARY_EXPRESSION]:
                this.visitBinary,
            [NodeTypes.LOGICAL_EXPRESSION]:
                this.visitBinary,
            [NodeTypes.LOGICAL_NOT]:
                this.visitUnary,
            [NodeTypes.UNARY]:
                this.visitUnary,
            [NodeTypes.GROUP_EXPRESSION]:
                this.visitGroup,
            [NodeTypes.ARRAY_EXPRESSION]:
                this.visitArrayExpression,
            [NodeTypes.IDENTIFIER]:
                this.visitIdentifier,
            [NodeTypes.NUMBER_LITERAL]:
                this.visitLeaf,
            [NodeTypes.SCIENTIFIC_LITERAL]:
                this.visitLeaf,
            [NodeTypes.STRING_LITERAL]:
                this.visitLeaf,
            [NodeTypes.BOOLEAN_LITERAL]:
                this.visitLeaf,
            [NodeTypes.NULL_LITERAL]:
                this.visitLeaf
        });
    }

    bind(ast) {
        this.visit(ast);
        // Las lecturas diferidas se resuelven fuera de orden; el modelo
        // conserva las referencias en el orden del código fuente.
        this.context.references.sort(
            (left, right) =>
                compareLocations(
                    left.node?.location,
                    right.node?.location
                )
        );

        return this.context;
    }

    mark(node) {
        this.context.recordScope(node);

        return node;
    }

    // Regiones ---------------------------------------------------------------

    runRegion(boundary, statements, before = () => {}) {
        const previous = this.region;
        const region = {
            boundary,
            pendingReads: [],
            functions: [],
            declarations: new Map()
        };

        this.region = region;

        try {
            this.context.withScope(boundary, () => {
                before();
                this.visitStatements(statements);
            });
            this.finishRegion(region);
        } finally {
            this.region = previous;
        }
    }

    finishRegion(region) {
        for (const pending of region.pendingReads) {
            this.classifyPendingRead(region, pending);
        }

        for (const declared of region.functions) {
            this.bindFunctionBody(declared);
        }
    }

    classifyPendingRead(region, pending) {
        const { node } = pending;
        const name = node.name;
        const outer =
            region.boundary.parent?.resolve(name) ??
            null;
        const later = pending.chain
            .map(scope => scope.resolveOwn(name))
            .find(symbol => symbol != null);

        if (later != null) {
            this.context.report(
                SemanticError.usedBeforeAssignment(
                    node,
                    {
                        shadowsOuter:
                            outer != null &&
                            region.boundary.type ===
                                SemanticScopeType.FUNCTION
                    }
                )
            );
            return;
        }

        const declarations =
            region.declarations.get(name);

        if (declarations != null) {
            this.context.report(
                SemanticError.outOfScope(
                    node,
                    {
                        loop: declarations.every(
                            declaration => declaration.loop
                        )
                    }
                )
            );
            return;
        }

        if (outer == null) {
            this.context.report(
                SemanticError.undefinedIdentifier(node)
            );
            return;
        }

        this.context.withScope(pending.scope, () => {
            this.bindRead(node, outer, pending.extraNodes);
        });
    }

    // Declaraciones ---------------------------------------------------------

    visitStatements(statements) {
        this.declareFunctions(statements);
        this.visitMany(statements ?? []);
    }

    /** Las funciones de un bloque son visibles en todo el bloque. */
    declareFunctions(statements) {
        for (const statement of statements ?? []) {
            if (statement?.type !== NodeTypes.FUNCTION_DECLARATION) {
                continue;
            }

            this.mark(statement);
            this.mark(statement.identifier);

            const name = statement.identifier.name;
            const existing =
                this.context.currentScope.resolveOwn(name);

            if (existing?.hasKind(SemanticSymbolKind.FUNCTION)) {
                this.context.report(
                    SemanticError.duplicateFunction(
                        statement.identifier
                    )
                );
            }

            const symbol = this.context.define(
                name,
                SemanticSymbolKind.FUNCTION,
                statement.identifier
            );

            this.context.bind(statement.identifier, symbol);
            this.context.bind(statement, symbol);
            this.region.functions.push({
                node: statement,
                scope: this.context.currentScope
            });
        }
    }

    bindFunctionBody({ node, scope }) {
        this.context.withScope(scope, () => {
            const functionScope =
                this.context.createFunctionScope(node);

            this.runRegion(
                functionScope,
                node.body?.statements ?? [],
                () => {
                    this.bindParameters(node.parameters ?? []);

                    if (node.body != null) {
                        this.mark(node.body);
                    }
                }
            );
        });
    }

    bindParameters(parameters) {
        const names = new Set();

        for (const parameter of parameters) {
            const name = parameter.identifier.name;

            if (names.has(name)) {
                this.context.report(
                    SemanticError.duplicateParameter(
                        parameter.identifier
                    )
                );
            }

            names.add(name);
            this.mark(parameter);
            this.mark(parameter.identifier);

            const symbol = this.context.define(
                name,
                SemanticSymbolKind.PARAMETER,
                parameter.identifier
            );

            this.context.bind(parameter.identifier, symbol);
            this.context.bind(parameter, symbol);
        }
    }

    /**
     * Reasigna la variable visible en la misma función o declara una nueva en
     * el bloque actual.
     */
    declareTarget(target, { loop = false } = {}) {
        this.mark(target);

        const identifier =
            target.type === NodeTypes.ACCESS
                ? target.identifier
                : target;
        const name = identifier.name;
        const visible = this.findVisible(
            name,
            symbol =>
                symbol.hasKind(SemanticSymbolKind.VARIABLE) ||
                symbol.hasKind(SemanticSymbolKind.PARAMETER)
        );
        let symbol;

        this.mark(identifier);

        if (visible != null) {
            symbol = visible.addDeclaration(
                SemanticSymbolKind.VARIABLE,
                identifier
            );
        } else {
            symbol = this.context.define(
                name,
                SemanticSymbolKind.VARIABLE,
                identifier
            );

            const declarations =
                this.region.declarations.get(name) ?? [];

            declarations.push({
                scope: this.context.currentScope,
                loop
            });
            this.region.declarations.set(name, declarations);
        }

        this.context.bind(identifier, symbol);
        this.context.bind(target, symbol);

        return symbol;
    }

    /** Busca un símbolo ya declarado entre el bloque actual y su frontera. */
    findVisible(name, accepts = () => true) {
        for (const scope of this.context.currentScope.chainToBoundary) {
            const symbol = scope.resolveOwn(name);

            if (symbol != null && accepts(symbol)) {
                return symbol;
            }
        }

        return null;
    }

    // Lecturas ----------------------------------------------------------------

    resolveRead(identifier, extraNodes = []) {
        this.mark(identifier);

        const symbol = this.findVisible(identifier.name);

        if (symbol != null) {
            this.bindRead(identifier, symbol, extraNodes);
            return;
        }

        this.region.pendingReads.push({
            node: identifier,
            extraNodes,
            scope: this.context.currentScope,
            chain: this.context.currentScope.chainToBoundary
        });
    }

    bindRead(identifier, symbol, extraNodes) {
        this.context.bind(identifier, symbol, true);

        for (const node of extraNodes) {
            this.context.bind(node, symbol);
        }
    }

    // Visitantes ----------------------------------------------------------------

    visitProgram(node) {
        this.mark(node);
        this.runRegion(
            this.context.globalScope,
            node.statements ?? []
        );
    }

    /** Cuerpo de `si`, `sino si`, `sino` o `mientras`: abre un bloque. */
    visitBlock(node) {
        if (node == null) {
            return;
        }

        const scope = this.context.createBlockScope(node);

        this.context.withScope(scope, () => {
            this.mark(node);
            this.visitStatements(node.statements ?? []);
        });
    }

    visitAssignment(node) {
        this.mark(node);
        this.mark(node.left);

        if (node.left?.type === NodeTypes.ACCESS) {
            this.visitMany(node.left.indexes ?? []);
        }

        this.visit(node.right);
        this.declareTarget(node.left);
    }

    visitIf(node) {
        this.mark(node);
        this.visit(node.condition);
        this.visitBlock(node.thenBlock);

        for (
            const branch
            of node.elseIfBranches ?? []
        ) {
            this.visit(branch.condition);
            this.visitBlock(branch.block);
        }

        if (node.elseBlock != null) {
            this.visitBlock(node.elseBlock);
        }
    }

    visitWhile(node) {
        this.mark(node);
        this.visit(node.condition);
        this.visitBlock(node.body);
    }

    /** El ciclo abre un ámbito para su variable de control y otro para su cuerpo. */
    visitFor(node) {
        this.mark(node);

        const loopScope =
            this.context.createBlockScope(node);

        this.context.withScope(loopScope, () => {
            const initializer = node.initializer;

            if (initializer != null) {
                this.mark(initializer);
                this.mark(initializer.left);
                this.visit(initializer.right);
                this.declareTarget(
                    initializer.left,
                    { loop: true }
                );
            }

            this.visit(node.condition);
            this.visit(node.increment);
            this.validateLiteralStep(node);
            this.visitBlock(node.body);
        });
    }

    /**
     * Un paso escrito como literal se comprueba aquí; uno calculado se
     * comprueba al ejecutar el ciclo.
     */
    validateLiteralStep(node) {
        const step = forLoopStep(node);

        if (step == null) {
            return;
        }

        const literal = evaluateLiteralStep(step);
        const descending = isDescendingForLoop(node);

        if (literal?.kind === "number" && !(literal.value > 0)) {
            this.context.report(
                SemanticError.forStepNotPositive(
                    step,
                    { value: literal.value, descending }
                )
            );
        } else if (literal?.kind === "non-number") {
            this.context.report(
                SemanticError.forStepNotNumber(
                    step,
                    { literal: literal.literal, descending }
                )
            );
        }
    }

    visitReturn(node) {
        this.mark(node);

        if (
            this.context.currentScope
                .enclosingFunction == null
        ) {
            this.context.report(
                SemanticError
                    .returnOutsideFunction(node)
            );
        }

        if (node.expression != null) {
            this.visit(node.expression);
        }
    }

    visitRead(node) {
        this.mark(node);
        this.visitMany(node.identifiers ?? []);
    }

    visitWrite(node) {
        this.mark(node);
        this.visitMany(node.expressions ?? []);
    }

    /** Ya se declaró al entrar a su bloque; su cuerpo se recorre al cerrar la región. */
    visitFunctionDeclaration(node) {
        this.mark(node);
    }

    visitArrayDeclaration(node) {
        this.mark(node);
        this.visitMany(node.dimensions ?? []);

        const symbol = this.declareTarget(node.identifier);

        this.context.bind(node, symbol);
    }

    visitFunctionCall(node) {
        this.mark(node);
        this.visit(node.identifier);
        this.visitMany(node.arguments ?? []);
    }

    visitAccess(node) {
        this.mark(node);
        this.resolveRead(node.identifier, [node]);
        this.visitMany(node.indexes ?? []);
    }

    visitBinary(node) {
        this.mark(node);
        this.visit(node.left);
        this.visit(node.right);
    }

    visitUnary(node) {
        this.mark(node);
        this.visit(node.operand);
    }

    visitGroup(node) {
        this.mark(node);
        this.visit(node.expression);
    }

    visitArrayExpression(node) {
        this.mark(node);
        this.visitMany(node.elements ?? []);
    }

    visitIdentifier(node) {
        this.resolveRead(node);
    }

    visitLeaf(node) {
        this.mark(node);
    }
}

function compareLocations(left, right) {
    return (
        (left?.startLine ?? 0) - (right?.startLine ?? 0) ||
        (left?.startColumn ?? 0) - (right?.startColumn ?? 0)
    );
}
