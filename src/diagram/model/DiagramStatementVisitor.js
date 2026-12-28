import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { DiagramGenerationError } from "../../errors/DiagramGenerationError.js";
import { DiagramASTVisitor } from "./DiagramASTVisitor.js";
import { DIAGRAM_EDITABLE_FIGURES, DIAGRAM_NODE_ROLES, DIAGRAM_STRUCTURAL_FIGURES } from "./DiagramEditableIdentity.js";
import { describeFields } from "./EditableFields.js";

/** Las instrucciones que son una sola figura. */
export class DiagramStatementVisitor extends DiagramASTVisitor {

    constructor(diagramContext, expressionVisitor) {
        super();

        this.diagramContext = diagramContext;
        this.expressionVisitor = expressionVisitor;
        this.registerHandlers({
            [NodeTypes.ASSIGNMENT]: this.assignment,
            [NodeTypes.FUNCTION_CALL]: this.functionCall,
            [NodeTypes.METHOD_CALL]: this.functionCall,
            [NodeTypes.WRITE_STATEMENT]: this.writeStatement,
            [NodeTypes.READ_STATEMENT]: this.readStatement,
            [NodeTypes.RETURN_STATEMENT]: this.returnStatement
        });
    }

    assignment(statement, diagram) {
        const editor = this.#describe(DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT, statement);

        return this.#createStep(diagram, statement, {
            type: "process",
            label: `${editor.target} = ${editor.expression}`,
            synthetic: statement.synthetic === true,
            editableFigure: DIAGRAM_EDITABLE_FIGURES.ASSIGNMENT,
            editor
        });
    }

    functionCall(statement, diagram) {
        if (!statement.identifier && !statement.method) {
            throw DiagramGenerationError.invalidStructure(
                "The function call does not have an identifier.",
                statement,
                "CLRS_INVALID_DIAGRAM_FUNCTION_CALL"
            );
        }

        const editor = this.#describe(DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL, statement);
        const target = this.diagramContext.getFunction(editor.identifier);

        return this.#createStep(diagram, statement, {
            type: "call",
            label: `${editor.identifier}(${editor.arguments})`,
            editableFigure: DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL,
            editor,
            ...this.#describeCallTarget(editor.identifier, target)
        });
    }

    /**
     * La llamada automática a `Principal`, donde se declara. Se puede consultar,
     * pero no es una instrucción del programa: ni se edita ni se elimina.
     */
    entryCall(declaration, diagram) {
        const { identifier, parameters } = this.#describe(DIAGRAM_STRUCTURAL_FIGURES.FUNCTION_DECLARATION, declaration);
        const target = this.diagramContext.getFunction(identifier);

        return this.#createStep(diagram, declaration, {
            type: "call",
            label: `${identifier}()`,
            location: declaration.identifier.location ?? declaration.location,
            synthetic: true,
            editableSynthetic: true,
            editableFigure: DIAGRAM_EDITABLE_FIGURES.FUNCTION_CALL,
            readOnly: true,
            deletable: false,
            editor: { identifier, arguments: parameters },
            ...this.#describeCallTarget(identifier, target)
        });
    }

    writeStatement(statement, diagram) {
        const editor = this.#describe(DIAGRAM_EDITABLE_FIGURES.WRITE, statement);

        return this.#createStep(diagram, statement, {
            type: "write",
            label: `Salida ${editor.expressions}`,
            editableFigure: DIAGRAM_EDITABLE_FIGURES.WRITE,
            editor
        });
    }

    readStatement(statement, diagram) {
        const editor = this.#describe(DIAGRAM_EDITABLE_FIGURES.READ, statement);

        return this.#createStep(diagram, statement, {
            type: "read",
            label: `Entrada ${editor.variables}`,
            editableFigure: DIAGRAM_EDITABLE_FIGURES.READ,
            editor
        });
    }

    returnStatement(statement, diagram) {
        const editor = this.#describe(DIAGRAM_EDITABLE_FIGURES.RETURN, statement);

        return this.#createStep(diagram, statement, {
            type: "return",
            label: `Retornar ${editor.expression}`,
            editableFigure: DIAGRAM_EDITABLE_FIGURES.RETURN,
            // La función conserva siempre un cierre: vaciar la expresión de su
            // último retorno lo convierte en Fin.
            deletable: this.diagramContext.getProtectedFunctionTerminal() !== statement,
            role: DIAGRAM_NODE_ROLES.EXPLICIT_RETURN,
            editor
        });
    }

    #describe(figure, statement) {
        return describeFields(this.expressionVisitor, figure, statement);
    }

    #describeCallTarget(name, target) {
        return target == null ? {} : { reference: { type: "function", name, subgraphId: target.subgraphId } };
    }

    #createStep(diagram, statement, node) {
        const id = this.diagramContext.createNode(diagram, {
            location: statement.location, sourceType: statement.type, ...node
        });

        return { entry: id, exit: id };
    }
}
