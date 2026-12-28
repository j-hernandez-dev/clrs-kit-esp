import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramGenerationError } from "../../errors/DiagramGenerationError.js";
import { DiagramASTVisitor } from "./DiagramASTVisitor.js";
import {
    DIAGRAM_EDGE_RELATIONS, DIAGRAM_EDITABLE_FIGURES, DIAGRAM_NODE_ROLES, DIAGRAM_STRUCTURAL_FIGURES
} from "./DiagramEditableIdentity.js";
import { describeFields, describeStructure } from "./EditableFields.js";
import { blockFallsThrough, sortSubgraphEdges } from "./DiagramUtilities.js";

/** Cada función, en su propio marco, y cada estructura, en el flujo donde está escrita. */
export class DiagramDeclarationVisitor extends DiagramASTVisitor {

    constructor(diagramContext, expressionVisitor, statementDispatcher) {
        super();

        this.diagramContext = diagramContext;
        this.expressionVisitor = expressionVisitor;
        this.statementDispatcher = statementDispatcher;
        this.registerHandlers({
            [NodeTypes.FUNCTION_DECLARATION]: this.functionDeclaration,
            [NodeTypes.STRUCTURE_DECLARATION]: this.structureDeclaration
        });
    }

    /** Declararla no ejecuta nada, pero es una figura más del flujo y un paso del recorrido. */
    structureDeclaration(statement, diagram) {
        const { editor, sections } = describeStructure(this.expressionVisitor, statement, this.diagramContext.getMethods(statement.identifier.name));
        const id = this.diagramContext.createNode(diagram, {
            type: "structure",
            label: sections.flat().join("\n"),
            // Cuántas líneas de la etiqueta tiene cada compartimento.
            sections: sections.map(({ length }) => length),
            location: statement.location,
            sourceType: NodeTypes.STRUCTURE_DECLARATION,
            editableFigure: DIAGRAM_STRUCTURAL_FIGURES.STRUCTURE_DECLARATION,
            editor
        });

        return { entry: id, exit: id };
    }

    functionDeclaration(statement, diagram) {
        if (!statement.identifier) {
            throw DiagramGenerationError.invalidStructure(
                "The function declaration does not have an identifier.",
                statement,
                "CLRS_INVALID_DIAGRAM_FUNCTION_DECLARATION"
            );
        }

        const scopeId = this.diagramContext.getCurrentScope();
        const editor = describeFields(this.expressionVisitor, DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION, statement);
        const statements = statement.body?.statements ?? [];
        const block = { scopeId, containerId: `${scopeId}/body`, branch: "body" };
        const subgraph = this.diagramContext.createSubgraph(diagram, { id: scopeId, title: editor.identifier });
        const functionDiagram = { ...diagram, nodes: subgraph.nodes, edges: subgraph.edges };
        const startId = this.diagramContext.createNode(functionDiagram, {
            type: "start",
            label: `${editor.identifier}(${editor.parameters})`,
            location: statement.identifier.location ?? statement.location,
            editableFigure: DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION,
            editor,
            identityPath: `${scopeId}/declaration`,
            identityContext: { ...block, statementIndex: null, statementCount: statements.length },
            sourceType: NodeTypes.FUNCTION_DECLARATION,
            role: DIAGRAM_NODE_ROLES.FUNCTION_START
        });
        const body = this.diagramContext.withProtectedFunctionTerminal(
            findFinalReturn(statements),
            () => this.diagramContext.buildBlock(functionDiagram, statements, this.statementDispatcher, block)
        );
        const connect = (source, target, label, relation, insertion) =>
            this.diagramContext.connect(functionDiagram, source, target, label, { relation, insertion });

        if (!body.first) {
            connect(startId, this.#createEnd(functionDiagram, body.insertionEnd), null,
                DIAGRAM_EDGE_RELATIONS.ENTRY, body.insertionEnd);
        } else {
            connect(startId, body.first, null, DIAGRAM_EDGE_RELATIONS.ENTRY, body.insertionStart);

            if (blockFallsThrough(body, functionDiagram)) {
                connect(body.last, this.#createEnd(functionDiagram, body.insertionEnd), body.lastExitLabel,
                    body.lastExitRelation === DIAGRAM_EDGE_RELATIONS.LOOP_EXIT
                        ? DIAGRAM_EDGE_RELATIONS.LOOP_EXIT : DIAGRAM_EDGE_RELATIONS.EXIT,
                    body.insertionEnd);
            }
        }

        sortSubgraphEdges(subgraph);
        diagram.subgraphs.push(subgraph);
    }

    /** `Fin` no está en el código: al darle una expresión se escribe `retornar`. */
    #createEnd(diagram, insertion) {
        return this.diagramContext.createNode(diagram, {
            type: "return",
            label: "Fin",
            synthetic: true,
            editableSynthetic: true,
            editableFigure: DIAGRAM_EDITABLE_FIGURES.RETURN,
            deletable: false,
            editor: { expression: "" },
            materialization: { kind: "implicit-return", relation: DIAGRAM_EDGE_RELATIONS.EXIT, insertion },
            identityPath: `${this.diagramContext.getCurrentScope()}/end`,
            role: DIAGRAM_NODE_ROLES.FUNCTION_END,
            sourceType: NodeTypes.RETURN_STATEMENT
        });
    }
}

/** El retorno con el que termina la función, también si es el de un `sino`. */
function findFinalReturn(statements) {
    const last = lastInstruction(statements);

    if (last?.type !== NodeTypes.IF_STATEMENT) {
        return last?.type === NodeTypes.RETURN_STATEMENT ? last : null;
    }

    const [yes, no] = [last.thenBlock, last.elseBlock].map(block => lastInstruction(block?.statements));

    return yes?.type === NodeTypes.RETURN_STATEMENT && no?.type === NodeTypes.RETURN_STATEMENT ? no : null;
}

/** Una función declarada dentro de otra no se ejecuta donde está escrita. */
function lastInstruction(statements) {
    return (statements ?? []).findLast(({ type }) => type !== NodeTypes.FUNCTION_DECLARATION) ?? null;
}
