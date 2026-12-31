import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
    DiagramASTVisitor
} from "./DiagramASTVisitor.js";
import {
    DIAGRAM_EDGE_RELATIONS,
    DIAGRAM_EDITABLE_FIGURES,
    DIAGRAM_NODE_ROLES
} from "./DiagramEditableIdentity.js";
import { describeFields } from "./EditableFields.js";
import { isDescendingForLoop } from "../../ast/statements/ForLoops.js";
import {
    blockFallsThrough,
    isTerminal
} from "./DiagramUtilities.js";

export class DiagramControlFlowVisitor
    extends DiagramASTVisitor {

    constructor(
        diagramContext,
        expressionVisitor,
        statementDispatcher
    ) {
        super();

        this.diagramContext = diagramContext;
        this.expressionVisitor =
            expressionVisitor;
        this.statementDispatcher =
            statementDispatcher;

        this.registerHandlers({
            [NodeTypes.IF_STATEMENT]:
                this.ifStatement,
            [NodeTypes.WHILE_STATEMENT]:
                this.whileStatement,
            [NodeTypes.FOR_STATEMENT]:
                this.forStatement
        });
    }

    /** Una figura con los datos de su formulario; `label` los une en su texto. */
    createEditableNode(diagram, { figure, statement, part = 0, location = statement.location, ...node }, label) {
        const editor = describeFields(this.expressionVisitor, figure, statement, part);

        return this.diagramContext.createNode(diagram, {
            ...node, label: label(editor), location, editableFigure: figure, editor, sourceType: statement.type
        });
    }

    ifStatement(statement, diagram) {
        const decisionId = this.createEditableNode(diagram, {
            type: "decision", figure: DIAGRAM_EDITABLE_FIGURES.IF, statement
        }, ({ condition }) => condition);
        const branches = [];
        const thenBlock = this.buildBlock(
            diagram,
            statement.thenBlock?.statements,
            this.diagramContext
                .createChildBlockOptions(
                    "then"
                )
        );

        branches.push({
            decision: decisionId,
            block: thenBlock,
            label: "Sí"
        });

        let previousDecision = decisionId;

        for (
            const branch
            of statement.elseIfBranches ?? []
        ) {
            const elseIfId = this.createEditableNode(diagram, {
                type: "decision", figure: DIAGRAM_EDITABLE_FIGURES.IF, statement, part: branches.length,
                location: branch.location ?? branch.condition?.location ?? statement.location
            }, ({ condition }) => condition);

            this.diagramContext.connect(
                diagram,
                previousDecision,
                elseIfId,
                "No",
                {
                    relation:
                        DIAGRAM_EDGE_RELATIONS
                            .BRANCH_CHAIN
                }
            );

            const block = this.buildBlock(
                diagram,
                branch.block?.statements,
                this.diagramContext
                    .createChildBlockOptions(
                        "else-if",
                        branches.length
                    )
            );

            branches.push({
                decision: elseIfId,
                block,
                label: "Sí"
            });
            previousDecision = elseIfId;
        }

        const hasElse =
            statement.elseBlock != null;
        const elseBlock = this.buildBlock(
            diagram,
            statement.elseBlock?.statements,
            this.diagramContext
                .createChildBlockOptions(
                    "else"
                )
        );

        branches.push({
            decision: previousDecision,
            block: elseBlock,
            label: "No"
        });

        const needsMerge =
            branches.some(branch =>
                blockFallsThrough(
                    branch.block,
                    diagram
                )
            ) || !hasElse;
        const mergeId =
            needsMerge
                ? this.diagramContext
                    .createNode(
                        diagram,
                        {
                            type: "merge",
                            label: ""
                        }
                    )
                : null;

        for (const branch of branches) {
            const {
                decision,
                block,
                label
            } = branch;

            if (block.first) {
                this.diagramContext.connect(
                    diagram,
                    decision,
                    block.first,
                    label,
                    {
                        relation:
                            DIAGRAM_EDGE_RELATIONS
                                .BRANCH,
                        insertion:
                            block.insertionStart
                    }
                );

                if (mergeId) {
                    this.connectToMerge(
                        block.last,
                        mergeId,
                        diagram,
                        block.insertionEnd,
                        block.lastExitRelation,
                        block.lastExitLabel
                    );
                }
            } else if (mergeId) {
                this.diagramContext.connect(
                    diagram,
                    decision,
                    mergeId,
                    label,
                    {
                        relation:
                            DIAGRAM_EDGE_RELATIONS
                                .BRANCH,
                        insertion:
                            block.insertionEnd
                    }
                );
            }
        }

        return {
            entry: decisionId,
            exit: mergeId ?? null
        };
    }

    whileStatement(statement, diagram) {
        const decisionId = this.createEditableNode(diagram, {
            type: "decision", figure: DIAGRAM_EDITABLE_FIGURES.WHILE, statement,
            role: DIAGRAM_NODE_ROLES.LOOP_DECISION
        }, ({ condition }) => condition);
        const body = this.buildBlock(
            diagram,
            statement.body?.statements,
            this.diagramContext
                .createChildBlockOptions(
                    "body",
                    "while"
                )
        );

        if (body.first) {
            this.diagramContext.connect(
                diagram,
                decisionId,
                body.first,
                "Sí",
                {
                    relation:
                        DIAGRAM_EDGE_RELATIONS
                            .LOOP_ENTRY,
                    insertion:
                        body.insertionStart
                }
            );

            if (
                blockFallsThrough(
                    body,
                    diagram
                )
            ) {
                this.diagramContext.connect(
                    diagram,
                    body.last,
                    decisionId,
                    body.lastExitLabel,
                    {
                        relation:
                            body.lastExitRelation ===
                                DIAGRAM_EDGE_RELATIONS
                                    .LOOP_EXIT
                                ? body.lastExitRelation
                                : DIAGRAM_EDGE_RELATIONS
                                    .LOOP_BACK,
                        insertion:
                            body.insertionEnd
                    }
                );
            }
        } else {
            this.diagramContext.connect(
                diagram,
                decisionId,
                decisionId,
                "Sí",
                {
                    relation:
                        DIAGRAM_EDGE_RELATIONS
                            .LOOP_BACK,
                    insertion:
                        body.insertionStart
                }
            );
        }

        return {
            entry: decisionId,
            exit: decisionId,
            exitLabel: "No",
            exitRelation:
                DIAGRAM_EDGE_RELATIONS
                    .LOOP_EXIT
        };
    }

    /**
     * Una sola figura: la preparación ya dice el inicio, el límite y el paso, así
     * que la comprobación y la actualización van implícitas en ella.
     */
    forStatement(statement, diagram) {
        const isDescending = isDescendingForLoop(statement);
        const preparationId = this.createEditableNode(diagram, {
            type: "preparation", statement, role: DIAGRAM_NODE_ROLES.FOR_PREPARATION,
            figure: isDescending ? DIAGRAM_EDITABLE_FIGURES.FOR_DOWNTO : DIAGRAM_EDITABLE_FIGURES.FOR_TO
        }, ({ variable, initialValue, finalValue, step }) =>
            `Para ${variable} = ${initialValue} ${isDescending ? "bajahasta" : "hasta"} ${finalValue}` +
            (step === "" ? "" : ` paso ${step}`));
        const body = this.buildBlock(
            diagram,
            statement.body?.statements,
            this.diagramContext
                .createChildBlockOptions(
                    "body",
                    "for"
                )
        );

        if (body.first) {
            this.diagramContext.connect(
                diagram,
                preparationId,
                body.first,
                null,
                {
                    relation:
                        DIAGRAM_EDGE_RELATIONS
                            .LOOP_ENTRY,
                    insertion:
                        body.insertionStart
                }
            );

            if (
                blockFallsThrough(
                    body,
                    diagram
                )
            ) {
                this.diagramContext.connect(
                    diagram,
                    body.last,
                    preparationId,
                    body.lastExitLabel,
                    {
                        relation:
                            body.lastExitRelation ===
                                DIAGRAM_EDGE_RELATIONS
                                    .LOOP_EXIT
                                ? body.lastExitRelation
                                : DIAGRAM_EDGE_RELATIONS
                                    .LOOP_BACK,
                        insertion:
                            body.insertionEnd
                    }
                );
            }
        } else {
            this.diagramContext.connect(
                diagram,
                preparationId,
                preparationId,
                null,
                {
                    relation:
                        DIAGRAM_EDGE_RELATIONS
                            .LOOP_BACK,
                    insertion:
                        body.insertionStart
                }
            );
        }

        return {
            entry: preparationId,
            exit: preparationId,
            exitLabel: null,
            exitRelation:
                DIAGRAM_EDGE_RELATIONS
                    .LOOP_EXIT
        };
    }

    buildBlock(
        diagram,
        statements,
        options = {}
    ) {
        return this.diagramContext.buildBlock(
            diagram,
            statements,
            this.statementDispatcher,
            options
        );
    }

    connectToMerge(
        nodeId,
        mergeId,
        diagram,
        insertion = null,
        exitRelation = null,
        exitLabel = null
    ) {
        if (
            !nodeId ||
            isTerminal(nodeId, diagram)
        ) {
            return false;
        }

        this.diagramContext.connect(
            diagram,
            nodeId,
            mergeId,
            exitLabel,
            {
                relation:
                    exitRelation ===
                        DIAGRAM_EDGE_RELATIONS
                            .LOOP_EXIT
                        ? exitRelation
                        : DIAGRAM_EDGE_RELATIONS
                            .MERGE,
                insertion
            }
        );

        return true;
    }
}
