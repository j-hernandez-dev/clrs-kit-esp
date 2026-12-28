import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramGenerationError } from "../../errors/DiagramGenerationError.js";
import { DiagramASTVisitor } from "./DiagramASTVisitor.js";
import { DiagramContext } from "./DiagramContext.js";
import { DiagramControlFlowVisitor } from "./DiagramControlFlowVisitor.js";
import { DiagramDeclarationVisitor } from "./DiagramDeclarationVisitor.js";
import { DIAGRAM_EDGE_RELATIONS, DIAGRAM_NODE_ROLES } from "./DiagramEditableIdentity.js";
import { DiagramExpressionVisitor } from "./DiagramExpressionVisitor.js";
import { DiagramStatementVisitor } from "./DiagramStatementVisitor.js";
import { isTerminal, sortSubgraphEdges } from "./DiagramUtilities.js";
import { getFunctionScopes, getGlobalFlow, getProgramStatements } from "./ProgramPaths.js";

/**
 * Coordina la generación de un modelo de diagrama desde el AST.
 */
export class DiagramVisitor extends DiagramASTVisitor {

    constructor(options = {}) {
        super();

        const dispatch = (statement, diagram) => this.visit(statement, diagram);

        this.diagramContext = options.diagramContext ??
            new DiagramContext({ sourceOrigin: options.sourceOrigin ?? null });
        this.expressionVisitor = options.expressionVisitor ??
            new DiagramExpressionVisitor({ sourceCode: options.sourceCode ?? null });
        this.statementVisitor = options.statementVisitor ??
            new DiagramStatementVisitor(this.diagramContext, this.expressionVisitor);
        this.controlFlowVisitor = options.controlFlowVisitor ??
            new DiagramControlFlowVisitor(this.diagramContext, this.expressionVisitor, dispatch);
        this.declarationVisitor = options.declarationVisitor ??
            new DiagramDeclarationVisitor(this.diagramContext, this.expressionVisitor, dispatch);

        this.registerHandlers({
            [NodeTypes.ASSIGNMENT]: this.visitStatement,
            [NodeTypes.FUNCTION_CALL]: this.visitStatement,
            [NodeTypes.METHOD_CALL]: this.visitStatement,
            [NodeTypes.WRITE_STATEMENT]: this.visitStatement,
            [NodeTypes.READ_STATEMENT]: this.visitStatement,
            [NodeTypes.RETURN_STATEMENT]: this.visitStatement,
            [NodeTypes.IF_STATEMENT]: this.visitControlFlow,
            [NodeTypes.WHILE_STATEMENT]: this.visitControlFlow,
            [NodeTypes.FOR_STATEMENT]: this.visitControlFlow,
            [NodeTypes.FUNCTION_DECLARATION]: this.visitDeclaration,
            [NodeTypes.STRUCTURE_DECLARATION]: this.visitDeclaration
        });
    }

    /** Primero se conocen todas las funciones; después, el cuerpo de cada una y el flujo global. */
    build(ast) {
        if (!ast) {
            throw DiagramGenerationError.astRequired();
        }

        if (ast.type !== NodeTypes.PROGRAM) {
            throw DiagramGenerationError.programRequired(ast);
        }

        this.diagramContext.reset();

        const diagram = this.diagramContext.createDiagram();
        const statements = getProgramStatements(ast);
        const functions = getFunctionScopes(statements);

        for (const [declaration, subgraphId] of functions) {
            const { identifier, method } = declaration;

            if (identifier) {
                this.diagramContext.registerFunction(identifier.name, { subgraphId });
            }
            if (method) { this.diagramContext.registerMethod(method.structure.name, declaration); }
        }

        for (const [declaration, scopeId] of functions) {
            this.diagramContext.withScope(scopeId, () => this.visit(declaration, diagram));
        }

        this.buildGlobalFlow(getGlobalFlow(statements), diagram, functions.size > 0);

        return diagram;
    }

    /** Con funciones, lo que se ejecuta fuera de ellas tiene también su marco. */
    buildGlobalFlow(statements, diagram, hasFunctions) {
        const context = this.diagramContext;
        const subgraph = hasFunctions
            ? context.createSubgraph(diagram, { id: "top_level", title: "Flujo global" })
            : null;
        const target = subgraph == null ? diagram : { ...diagram, nodes: subgraph.nodes, edges: subgraph.edges };
        const scopeId = subgraph?.id ?? "__main__";

        context.withScope(scopeId, () => context.withBlock({ scopeId, containerId: `${scopeId}/body`, branch: "body" }, () => {
            let previous = {
                exit: context.createNode(target, {
                    type: "start", label: "Inicio", identityPath: `${scopeId}/start`, role: DIAGRAM_NODE_ROLES.GLOBAL_START
                })
            };

            for (const [index, statement] of statements.entries()) {
                const result = context.withStatement(statement, index, () =>
                    statement.type === NodeTypes.FUNCTION_DECLARATION
                        ? this.statementVisitor.entryCall(statement, target)
                        : this.visit(statement, target));

                // Tras un retorno no se llega a lo que sigue.
                if (previous == null || !result?.entry) { continue; }

                context.connect(target, previous.exit, result.entry, previous.exitLabel ?? null, {
                    relation: previous.exitRelation ?? DIAGRAM_EDGE_RELATIONS.SEQUENCE,
                    insertion: context.createInsertionPoint(index, index === 0 ? "start" : "between")
                });
                previous = result.fallsThrough === false || !result.exit || isTerminal(result.exit, target) ? null : result;
            }

            const endId = context.createNode(target, {
                type: "return", label: "Fin", identityPath: `${scopeId}/end`, role: DIAGRAM_NODE_ROLES.GLOBAL_END
            });

            if (previous != null) {
                context.connect(target, previous.exit, endId, previous.exitLabel ?? null, {
                    relation: previous.exitRelation === DIAGRAM_EDGE_RELATIONS.LOOP_EXIT
                        ? DIAGRAM_EDGE_RELATIONS.LOOP_EXIT : DIAGRAM_EDGE_RELATIONS.EXIT,
                    insertion: context.createInsertionPoint(statements.length, "end")
                });
            }
        }));

        if (subgraph != null) {
            sortSubgraphEdges(subgraph);
            diagram.subgraphs.push(subgraph);
        }
    }

    visitStatement(statement, diagram) {
        return this.statementVisitor.visit(statement, diagram);
    }

    visitControlFlow(statement, diagram) {
        return this.controlFlowVisitor.visit(statement, diagram);
    }

    visitDeclaration(statement, diagram) {
        return this.declarationVisitor.visit(statement, diagram);
    }

}

/** El modelo de un programa, sin opciones. */
export function build(ast) {
    return new DiagramVisitor().build(ast);
}
