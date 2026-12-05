import { ReportNode } from "./ReportNode.js";
import { CostNode } from "./CostNode.js";
import { BlockCostNode } from "./BlockCostNode.js";
import { ComplexAnalysisError } from "../errors/ComplexAnalysisError.js";
import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { formatCostExpression } from "./algebra/CostExpressionFormatter.js";
import {
    IterationAnalysisService
} from "./iteration/IterationAnalysisService.js";
import {
    SymbolicValueResolver
} from "./iteration/SymbolicValueResolver.js";
import {
    AsymptoticAnalysisService
} from "./asymptotic/AsymptoticAnalysisService.js";
import {
    RecurrenceInputAnalysisService
} from "./recurrence/RecurrenceInputAnalysisService.js";
import {
    createScenarioCost,
    createUniformScenarioCost,
    ScenarioCostConfidence,
    ScenarioCostModel,
    sumScenarioCosts
} from "./scenario/index.js";
import {
    UnknownComplexityAnalysisService
} from "./unknown/index.js";
import {
    FunctionSemanticSummaryService
} from "./function-semantics/index.js";
import { NodeTypes } from "../ast/core/NodeTypes.js";
import { ASTVisitor } from "../ast/visitors/ASTVisitor.js";
import {
    ComplexityControlFlowAnalysisService
} from "./soundness/index.js";

import { analyzeGuiCosts } from "./gui/GuiCostAnalysis.js";
import { buildCallCostExpression, collectCallCostExpressions } from "./CostCallExpressions.js";
import { aggregateLoopIterations } from "./summation/LoopCostAggregation.js";
import { growsWithInput, haveUniformTightOrder } from "./asymptotic/UniformOrder.js";
import { CostExpressionKind } from "./algebra/CostExpression.js";
import {
    alternativeExecutionBounds,
    ExecutionExit,
    leafExecutionBounds,
    loopExecutionBounds,
    sequenceExecutionBounds
} from "./scenario/ExecutionBounds.js";
import {
    analyzeFunctionInputs,
    createInputWitnessOracles,
    READ_ONLY_CALL_NAMES
} from "./scenario/InputWitness.js";
import {
    assignedVariables,
    changedSymbols,
    FactContext,
    lengthSymbol,
    resizedArrays,
    scaleAffine,
    subtractAffine,
    toAffine
} from "./scenario/FactContext.js";
import { exitsOnFirstIteration } from "./scenario/FirstIteration.js";

const READ_ONLY_CALLS = new Set(READ_ONLY_CALL_NAMES);

const C = Cost.symbol("c");

export class CostAnalysisVisitor extends ASTVisitor {

    constructor(options = {}) {
        super();

        this.iterationAnalyzer =
            options.iterationAnalyzer ??
            new IterationAnalysisService();
        this.iterationAnalysis = null;
        this.recurrenceInputAnalyzer =
            options.recurrenceInputAnalyzer ??
            new RecurrenceInputAnalysisService();
        this.recurrenceInputAnalysis =
            null;
        this.functionSemanticSummaryAnalyzer =
            options
                .functionSemanticSummaryAnalyzer ??
            new FunctionSemanticSummaryService();
        this.functionSemanticSummaryAnalysis =
            null;
        this.asymptoticAnalyzer =
            options.asymptoticAnalyzer ??
            new AsymptoticAnalysisService();
        this.unknownComplexityAnalyzer =
            options
                .unknownComplexityAnalyzer ??
            new UnknownComplexityAnalysisService();
        this.callArgumentResolver =
            options.callArgumentResolver ??
            new SymbolicValueResolver();
        this.controlFlowAnalyzer =
            options.controlFlowAnalyzer ??
            new ComplexityControlFlowAnalysisService();
        this.controlFlowAnalysis = null;

        this.registerHandlers({
            [NodeTypes.ASSIGNMENT]:
                this.assignment,

            [NodeTypes.WRITE_STATEMENT]:
                this.writeStatement,

            [NodeTypes.READ_STATEMENT]:
                this.readStatement,

            [NodeTypes.RETURN_STATEMENT]:
                this.returnStatement,

            [NodeTypes.FUNCTION_CALL]:
                this.functionCall,

            [NodeTypes.FUNCTION_DECLARATION]:
                this.functionsDeclaration,

            [NodeTypes.IF_STATEMENT]:
                this.ifStatement,

            [NodeTypes.WHILE_STATEMENT]:
                this.whileStatement,

            [NodeTypes.FOR_STATEMENT]:
                this.forStatement
        });
    }

    costAnalysis(ast) {
        if (!ast) {
            throw new ComplexAnalysisError(
                "There is no AST to analyze"
            );
        }

        if (ast.type !== NodeTypes.PROGRAM) {
            throw new ComplexAnalysisError(
                "The root node must be a Program"
            );
        }

        this.guiCostAnalysis = analyzeGuiCosts(ast);
        this.oracles =
            createInputWitnessOracles(null).slice(0, 1);
        this.inputFacts =
            analyzeFunctionInputs(null);
        this.factContext =
            FactContext.empty();
        this.functionSemanticSummaryAnalysis =
            this.functionSemanticSummaryAnalyzer
                .analyze(ast);
        if (
            this.callArgumentResolver instanceof
            SymbolicValueResolver
        ) {
            this.callArgumentResolver
                .functionSummaryResolver =
                this.functionSemanticSummaryAnalysis;
        }
        this.controlFlowAnalysis =
            this.controlFlowAnalyzer
                .analyze(ast, {
                    functionSummaryResolver:
                        this
                            .functionSemanticSummaryAnalysis
                });
        this.iterationAnalysis =
            this.iterationAnalyzer
                .analyze(ast, {
                    functionSummaryResolver:
                        this
                            .functionSemanticSummaryAnalysis,
                    controlFlowAnalysis:
                        this.controlFlowAnalysis
                });
        this.recurrenceInputAnalysis =
            this.recurrenceInputAnalyzer
                .analyze(ast, {
                    functionSummaryResolver:
                        this
                            .functionSemanticSummaryAnalysis,
                    controlFlowAnalysis:
                        this.controlFlowAnalysis
                });

        const nodes =
            this.visitMany(ast.statements)
                .filter(Boolean);

        const report =
            new ReportNode(
                nodes,
                this.iterationAnalysis,
                this.recurrenceInputAnalysis,
                this.controlFlowAnalysis
            );

        attachScenarioCostModel(
            report,
            nodes
        );
        if (this.guiCostAnalysis.calls.length) {
            Object.defineProperty(report, "guiCostModel", { value: this.guiCostAnalysis });
        }
        attachFunctionSemanticSummaryModel(
            report,
            this.functionSemanticSummaryAnalysis
        );

        this.asymptoticAnalyzer
            .analyze(report);
        this.unknownComplexityAnalyzer
            .analyze(report);

        return report;
    }

    statementType(statement) {
        return this.visit(statement);
    }

    getFunctionCall(statement) {
        return buildCallCostExpression(statement, this.callCostContext());
    }

    getFunctionCalls(statement) {
        return collectCallCostExpressions(statement, this.callCostContext());
    }

    callCostContext() {
        return {
            guiCostAnalysis: this.guiCostAnalysis,
            recurrenceInputAnalysis: this.recurrenceInputAnalysis,
            callArgumentResolver: this.callArgumentResolver
        };
    }

    buildInstructionExpression(
        statement
    ) {
        return Cost.sum([
            C,
            ...this.getFunctionCalls(
                statement
            )
        ]);
    }

    /**
     * Genera una asignación.
     *
     * @param {any} statement
     */
    assignment(statement) {
        return this.costNodeFactory(
            statement.type,
            statement.location,
            this.buildInstructionExpression(
                statement.right
            )
        );
    }

    /**
     * Genera una declaración de función o procedimiento.
     *
     * @param {any} statement
     */
    functionsDeclaration(statement) {
        const previousOracles = this.oracles;
        const previousFacts = this.inputFacts;
        const previousContext = this.factContext;

        this.oracles =
            createInputWitnessOracles(statement);
        this.inputFacts =
            analyzeFunctionInputs(statement);
        this.factContext =
            FactContext.empty();

        try {
            return this.buildFunctionNode(statement);
        } finally {
            this.oracles = previousOracles;
            this.inputFacts = previousFacts;
            this.factContext = previousContext;
        }
    }

    buildFunctionNode(statement) {
        const body =
            this.buildBlock(
                statement.body.statements
            );
        const parameters =
            (statement.parameters ?? [])
                .map(parameter =>
                    parameter.identifier
                        ?.name
                )
                .filter(Boolean)
                .map(name =>
                    Cost.symbol(name)
                );
        const scenarioCost =
            this.buildFunctionScenarioCost(
                statement.identifier.name,
                parameters,
                body.scenarioCost
            );

        const node = this.blockNodeFactory(
            NodeTypes.FUNCTION_DECLARATION,
            statement.location,
            scenarioCost.worst,
            body.instructions,
            scenarioCost
        );
        const bounds = body.executionBounds;
        const highs = this.oracles.map(
            oracle => bounds[oracle.id].high
        );

        attachExecutionBounds(node, bounds);
        Object.defineProperties(node, {
            // Mejor caso acotado: el costo de la entrada testigo más barata.
            // A diferencia del mínimo sintáctico, no elige ramas cuya
            // condición no puede controlarse con la entrada.
            boundedBest: {
                value:
                    this.buildFunctionExpression(
                        statement.identifier.name,
                        parameters,
                        highs.length === 1
                            ? highs[0]
                            : Cost.minimum(highs)
                    )
            },
            // Cota inferior de toda ejecución (sin entrada testigo).
            boundedLower: {
                value:
                    this.buildFunctionExpression(
                        statement.identifier.name,
                        parameters,
                        bounds[this.oracles[0].id].low
                    )
            },
            executionOracles: {
                value: this.oracles
            }
        });

        return node;
    }

    buildFunctionScenarioCost(
        name,
        parameters,
        bodyScenario
    ) {
        return createScenarioCost({
            best:
                this.buildFunctionExpression(
                    name,
                    parameters,
                    bodyScenario.best
                ),
            worst:
                this.buildFunctionExpression(
                    name,
                    parameters,
                    bodyScenario.worst
                ),
            assumptions:
                bodyScenario.assumptions,
            evidence:
                bodyScenario.evidence,
            confidence:
                bodyScenario.confidence
        });
    }

    buildFunctionExpression(
        name,
        parameters,
        bodyExpression
    ) {
        const costName =
            "T" + name;
        const left =
            Cost.call(
                costName,
                parameters
            );

        return containsCostCall(
            bodyExpression,
            costName
        )
            ? Cost.recurrence(
                left,
                bodyExpression
            )
            : Cost.equation(
                left,
                bodyExpression
            );
    }

    /**
     * Genera una instrucción de salida.
     *
     * @param {any} statement
     */
    writeStatement(statement) {
        return this.costNodeFactory(
            statement.type,
            statement.location,
            this.buildInstructionExpression(
                statement.expressions ?? []
            )
        );
    }

    /**
     * Genera una instrucción de lectura (input).
     *
     * @param {any} statement
     */
    readStatement(statement) {
        return this.costNodeFactory(
            statement.type,
            statement.location,
            C
        );
    }

    /**
     * @param {any} statement
     */
    returnStatement(statement) {
        return this.costNodeFactory(
            statement.type,
            statement.location,
            this.buildInstructionExpression(
                statement.expression
            )
        );
    }

    /**
     * @param {any} statement
     */
    functionCall(statement) {
        return this.costNodeFactory(
            statement.type,
            statement.location,
            this.guiCostAnalysis?.calls.length
                ? Cost.sum([this.getFunctionCall(statement), ...this.getFunctionCalls(statement.arguments)])
                : this.getFunctionCall(statement)
        );
    }

    buildInstructions(statements = []) {
        const reachable =
            statements.filter(statement =>
                this.controlFlowAnalysis
                    ?.isReachable(statement) ??
                true
            );

        return reachable.map(statement => {
            const node = this.visit(statement);

            this.advanceFacts(statement);

            return node;
        });
    }

    /**
     * Actualiza los hechos después de ejecutar una instrucción simple. Las
     * instrucciones compuestas (`si`, ciclos) ya dejaron su propio contexto
     * de salida.
     */
    advanceFacts(statement) {
        if (
            statement?.type === NodeTypes.IF_STATEMENT ||
            statement?.type === NodeTypes.WHILE_STATEMENT ||
            statement?.type === NodeTypes.FOR_STATEMENT
        ) {
            return;
        }

        const resized =
            [...resizedArrays(
                statement,
                this.inputFacts.arrayParameters,
                READ_ONLY_CALLS
            )].map(lengthSymbol);
        const context =
            statement?.type === NodeTypes.ASSIGNMENT
                ? this.factContext.assign(
                    statement.left,
                    statement.right
                )
                : this.factContext.kill(
                    assignedVariables(statement)
                );

        this.factContext = context.kill(resized);
    }

    /**
     * Símbolos cuyos hechos deja de valer un fragmento (un cuerpo de ciclo,
     * las ramas de un `si`).
     */
    changedIn(node) {
        return changedSymbols(
            node,
            this.inputFacts.arrayParameters,
            READ_ONLY_CALLS
        );
    }

    /**
     * Oráculos que evalúan las condiciones con un contexto de hechos fijo.
     */
    oraclesIn(context) {
        return this.oracles.map(oracle =>
            bindOracle(oracle, context)
        );
    }

    buildBlockExpression(nodes = []) {
        return this.buildBlockScenarioCost(
            nodes
        ).worst;
    }

    buildBlockScenarioCost(nodes = []) {
        return sumScenarioCosts(
            nodes.map(
                node =>
                    node.scenarioCost
            )
        );
    }

    buildBlockCost(
        prefixExpression,
        instructions
    ) {
        return this.buildBlockScenario(
            createUniformScenarioCost(
                prefixExpression
            ),
            instructions
        ).worst;
    }

    buildBlockScenario(
        prefixScenario,
        instructions
    ) {
        const body =
            this.buildBlockScenarioCost(
                instructions
            );

        return createScenarioCost({
            best:
                Cost.sum([
                    prefixScenario.best,
                    Cost.group(
                        body.best
                    )
                ]),
            worst:
                Cost.sum([
                    prefixScenario.worst,
                    Cost.group(
                        body.worst
                    )
                ]),
            assumptions: [
                ...prefixScenario.assumptions,
                ...body.assumptions
            ],
            evidence: [
                ...prefixScenario.evidence,
                ...body.evidence
            ],
            confidence: {
                best:
                    combineScenarioConfidence([
                        prefixScenario.confidence.best,
                        body.confidence.best
                    ]),
                worst:
                    combineScenarioConfidence([
                        prefixScenario.confidence.worst,
                        body.confidence.worst
                    ])
            }
        });
    }

    buildBlock(statements = []) {
        const instructions =
            this.buildInstructions(
                statements
            );
        const scenarioCost =
            this.buildBlockScenarioCost(
                instructions
            );
        const costExpression =
            scenarioCost.worst;

        return {
            instructions,
            costExpression,
            scenarioCost,
            executionBounds:
                this.sequenceBounds(
                    null,
                    instructions
                ),
            expression:
                formatCostExpression(
                    costExpression
                )
        };
    }

    buildBlockNode(
        type,
        location,
        prefixExpression,
        statements,
        prefixScenario = null
    ) {
        const instructions =
            this.buildInstructions(
                statements
            );
        const scenarioCost =
            this.buildBlockScenario(
                prefixScenario ??
                    createUniformScenarioCost(
                        prefixExpression
                    ),
                instructions
            );
        const costExpression =
            scenarioCost.worst;
        const node =
            this.blockNodeFactory(
                type,
                location,
                costExpression,
                instructions,
                scenarioCost
            );

        attachExecutionBounds(
            node,
            this.sequenceBounds(
                prefixExpression,
                instructions
            )
        );

        return {
            node,
            instructions
        };
    }

    /**
     * Genera estructura if / else if / else.
     *
     * @param {any} statement
     */
    ifStatement(statement) {
        const branches = [];
        const expressions = [];
        const ifConditionCalls =
            this.getFunctionCalls(
                statement.condition
            );
        const ifConditionCost =
            this.buildConditionCost(
                1,
                ifConditionCalls
            );
        let branchNumber = 1;
        const factsBefore = this.factContext;
        const previousConditions = [];

        this.factContext =
            factsBefore.assume(statement.condition);
        previousConditions.push(statement.condition);

        const ifBranch =
            this.buildBlockNode(
                NodeTypes.IF_STATEMENT,
                statement.location,
                ifConditionCost,
                statement.thenBlock.statements
            );

        branches.push(ifBranch.node);
        expressions.push(
            ifBranch.node.costExpression
        );

        const accumulatedConditionCalls =
            [];

        for (
            const elseIf
            of statement.elseIfBranches
        ) {
            accumulatedConditionCalls.push(
                ...this.getFunctionCalls(
                    elseIf.condition
                )
            );
            branchNumber++;

            const prefixExpression =
                this.buildConditionCost(
                    branchNumber,
                    [
                        ...ifConditionCalls,
                        ...accumulatedConditionCalls
                    ]
                );
            this.factContext =
                assumeAll(
                    factsBefore,
                    previousConditions.map(negateCondition)
                ).assume(elseIf.condition);
            previousConditions.push(elseIf.condition);

            const branch =
                this.buildBlockNode(
                    "ElseIfStatement",
                    elseIf.condition.location,
                    prefixExpression,
                    elseIf.block.statements
                );

            branches.push(branch.node);
            expressions.push(
                branch.node.costExpression
            );
        }

        if (statement.elseBlock) {
            const conditionCount =
                statement.elseIfBranches
                    .length === 0
                    ? 1
                    : branchNumber;
            const prefixExpression =
                this.buildConditionCost(
                    conditionCount,
                    [
                        ...ifConditionCalls,
                        ...accumulatedConditionCalls
                    ]
                );
            this.factContext =
                assumeAll(
                    factsBefore,
                    previousConditions.map(negateCondition)
                );

            const branch =
                this.buildBlockNode(
                    "ElseStatement",
                    statement.elseBlock
                        .location,
                    prefixExpression,
                    statement.elseBlock
                        .statements
                );

            branches.push(branch.node);
            expressions.push(
                branch.node.costExpression
            );
        }

        const fallthrough =
            statement.elseBlock == null
                ? this.buildConditionCost(
                    branchNumber,
                    [
                        ...ifConditionCalls,
                        ...accumulatedConditionCalls
                    ]
                )
                : null;

        const blockExpression =
            expressions.length === 1
                ? expressions[0]
                : Cost.maximum(
                    expressions
                );
        const bestExpressions = [
            ...branches.map(
                branch =>
                    branch.scenarioCost.best
            ),
            ...(
                fallthrough == null
                    ? []
                    : [fallthrough]
            )
        ];
        const branchAssumptions =
            branches.flatMap(
                branch =>
                    branch
                        .scenarioCost
                        .assumptions
            );
        const branchEvidence =
            branches.flatMap(
                branch =>
                    branch
                        .scenarioCost
                        .evidence
            );
        // Si ninguna rama sale de la función, todas continúan con las mismas
        // instrucciones; y si además todas tienen el mismo orden ajustado, el
        // máximo y el mínimo conservan ese orden sin importar qué rama se
        // tome. Una rama con `retornar` omite lo que sigue, por lo que la suma
        // secuencial sólo acota por arriba.
        const sharedContinuation =
            !branchesMayReturn(statement);
        const fallthroughExpressions =
            fallthrough == null
                ? []
                : [fallthrough];
        const worstUniform =
            sharedContinuation &&
            haveUniformTightOrder([
                ...expressions,
                ...fallthroughExpressions
            ]);
        const bestUniform =
            sharedContinuation &&
            haveUniformTightOrder(
                bestExpressions
            );
        const fallthroughConfidence =
            fallthrough == null
                ? []
                : [ScenarioCostConfidence.EXACT];
        const scenarioCost =
            createScenarioCost({
                best:
                    bestExpressions.length === 1
                        ? bestExpressions[0]
                        : Cost.minimum(
                            bestExpressions
                        ),
                worst:
                    blockExpression,
                assumptions: [
                    ...(
                        bestUniform && worstUniform
                            ? []
                            : [
                                "Las rutas sintácticas se consideran potencialmente alcanzables hasta incorporar análisis de caminos."
                            ]
                    ),
                    ...branchAssumptions
                ],
                evidence: [
                    bestUniform && worstUniform
                        ? "Todas las rutas tienen el mismo orden ajustado y continúan con las mismas instrucciones: el máximo y el mínimo conservan ese orden."
                        : "El mejor caso usa la ruta sintáctica de menor costo y el peor conserva el máximo histórico.",
                    ...branchEvidence
                ],
                confidence: {
                    best:
                        bestUniform
                            ? combineScenarioConfidence([
                                ...branches.map(
                                    branch =>
                                        branch
                                            .scenarioCost
                                            .confidence.best
                                ),
                                ...fallthroughConfidence
                            ])
                            : ScenarioCostConfidence
                                .SYNTACTIC_BOUND,
                    worst:
                        worstUniform
                            ? combineScenarioConfidence([
                                ...branches.map(
                                    branch =>
                                        branch
                                            .scenarioCost
                                            .confidence.worst
                                ),
                                ...fallthroughConfidence
                            ])
                            : ScenarioCostConfidence
                                .UPPER_BOUND
                }
            });

        const ifBlock = this.blockNodeFactory(
            "IfBlock",
            statement.location,
            blockExpression,
            branches,
            scenarioCost
        );
        const conditions = [
            statement.condition,
            ...statement.elseIfBranches.map(
                branch => branch.condition
            )
        ];

        this.factContext =
            factsBefore.kill(
                this.changedIn(statement)
            );

        attachExecutionBounds(
            ifBlock,
            alternativeExecutionBounds(
                this.oraclesIn(factsBefore),
                [
                    ...branches.map((branch, index) => ({
                        condition:
                            conditions[index] ?? null,
                        bounds: this.boundsOf(branch)
                    })),
                    ...(
                        fallthrough == null
                            ? []
                            : [{
                                condition: null,
                                bounds:
                                    this.leafBounds(
                                        fallthrough
                                    )
                            }]
                    )
                ]
            )
        );

        return ifBlock;
    }

    buildConditionCost(
        conditionCount,
        functionCalls
    ) {
        const baseCost =
            conditionCount === 1
                ? C
                : Cost.product([
                    Cost.constant(
                        conditionCount
                    ),
                    C
                ]);

        return Cost.sum([
            baseCost,
            ...functionCalls
        ]);
    }

    buildLoopExpression(
        iterations,
        conditionCost,
        bodyExpression,
        iterationAnalysis = null
    ) {
        const iterationWork = Cost.sum([
            conditionCost,
            Cost.group(bodyExpression)
        ]);

        return Cost.sum([
            conditionCost,
            aggregateLoopIterations(
                iterations,
                iterationWork,
                iterationAnalysis,
                this.functionSemanticSummaryAnalysis
            )
        ]);
    }

    buildLoopNode(
        type,
        location,
        iterations,
        headerCost,
        statements,
        iterationAnalysis = null,
        statement = null,
        contexts = null
    ) {
        const body =
            this.buildBlock(statements);
        const scenarioCost =
            createScenarioCost({
                best:
                    this.buildLoopExpression(
                        iterations,
                        headerCost,
                        body.scenarioCost.best,
                        iterationAnalysis
                    ),
                worst:
                    this.buildLoopExpression(
                        iterations,
                        headerCost,
                        body.scenarioCost.worst,
                        iterationAnalysis
                    ),
                assumptions: [
                    ...(
                        iterationAnalysis
                            ?.assumptions ?? []
                    ),
                    ...body
                        .scenarioCost
                        .assumptions
                ],
                evidence:
                    [
                        ...(
                            iterationAnalysis
                                ?.trajectory
                                ?.evidence ?? []
                        ),
                        ...body.scenarioCost
                            .evidence
                    ],
                confidence: {
                    best:
                        loopConfidence(
                            body.scenarioCost
                                .confidence.best,
                            iterationAnalysis
                        ),
                    worst:
                        loopConfidence(
                            body.scenarioCost
                                .confidence.worst,
                            iterationAnalysis
                        )
                }
            });
        const costExpression =
            scenarioCost.worst;
        const node =
            this.blockNodeFactory(
                type,
                location,
                costExpression,
                body.instructions,
                scenarioCost
            );
        const executionBounds =
            this.loopBounds(
                statement,
                iterationAnalysis,
                body.executionBounds,
                (count, bodyExpression, side) =>
                    this.buildLoopExpression(
                        count,
                        side === "low"
                            ? this.lowerCost(headerCost)
                            : headerCost,
                        bodyExpression,
                        iterationAnalysis
                    ),
                contexts
            );

        attachExecutionBounds(node, executionBounds);

        return {
            node,
            executionBounds,
            costExpression,
            expression:
                formatCostExpression(
                    costExpression
                ),
            instructions:
                body.instructions,
            scenarioCost
        };
    }

    /**
     * Genera estructura while.
     *
     * @param {any} statement
     */
    whileStatement(statement) {
        const iterationAnalysis =
            this.iterationAnalysis
                ?.get(statement) ??
            null;
        const conditionCost =
            this.buildInstructionExpression(
                statement.condition
            );
        const factsBefore = this.factContext;
        const invariant =
            factsBefore.kill(
                this.changedIn(statement)
            );
        const contexts = {
            entry: factsBefore,
            invariant,
            first:
                factsBefore.assume(
                    statement.condition
                )
        };

        this.factContext =
            invariant.assume(statement.condition);

        const loop =
            this.buildLoopNode(
                NodeTypes.WHILE_STATEMENT,
                statement.location,
                iterationAnalysis
                    ?.iterations ??
                    Cost.unknown(),
                conditionCost,
                statement.body.statements,
                iterationAnalysis,
                statement,
                contexts
            );

        this.factContext = invariant;
        const block =
            this.blockNodeFactory(
                "WhileBlock",
                statement.location,
                loop.costExpression,
                [loop.node],
                loop.scenarioCost
            );

        attachExecutionBounds(
            block,
            loop.executionBounds
        );

        attachIterationAnalysis(
            loop.node,
            iterationAnalysis
        );
        attachIterationAnalysis(
            block,
            iterationAnalysis
        );

        return block;
    }

    buildForExpression(
        initializerCost,
        conditionCost,
        incrementCost,
        iterations,
        bodyExpression,
        iterationAnalysis = null
    ) {
        return Cost.sum([
            initializerCost,
            Cost.product([
                Cost.group(
                    Cost.sum([
                        iterations,
                        Cost.constant(1)
                    ])
                ),
                Cost.group(
                    conditionCost
                )
            ]),
            aggregateLoopIterations(
                iterations,
                Cost.sum([
                    incrementCost,
                    Cost.group(bodyExpression)
                ]),
                iterationAnalysis,
                this.functionSemanticSummaryAnalysis
            )
        ]);
    }

    /**
     * Genera estructura for.
     *
     * @param {any} statement
     */
    forStatement(statement) {
        const iterationAnalysis =
            this.iterationAnalysis
                ?.get(statement) ??
            null;
        const iterations =
            iterationAnalysis
                ?.iterations ??
            Cost.unknown();
        const initializerCost =
            this.buildInstructionExpression(
                statement.initializer
            );
        const conditionCost =
            this.buildInstructionExpression(
                statement.condition
            );
        const incrementCost =
            this.buildInstructionExpression(
                statement.increment
            );
        const factsBefore = this.factContext;
        const initialized =
            factsBefore.assign(
                statement.initializer?.left,
                statement.initializer?.right
            );
        const changed = this.changedIn(statement);
        const invariant = initialized.kill(changed);
        const contexts = {
            entry: initialized,
            invariant,
            first:
                initialized.assume(
                    statement.condition
                )
        };

        this.factContext =
            invariant
                .withInequalities(
                    forProgressFacts(
                        statement,
                        factsBefore,
                        changed
                    )
                )
                .assume(statement.condition);

        const body =
            this.buildBlock(
                statement.body.statements
            );

        this.factContext = invariant;
        const fullExpression =
            this.buildForExpression(
                initializerCost,
                conditionCost,
            incrementCost,
            iterations,
            body.costExpression,
            iterationAnalysis
            );
        const scenarioCost =
            createScenarioCost({
                best:
                    this.buildForExpression(
                        initializerCost,
                        conditionCost,
                        incrementCost,
                        iterations,
                        body.scenarioCost.best,
                        iterationAnalysis
                    ),
                worst:
                    fullExpression,
                assumptions: [
                    ...(
                        iterationAnalysis
                            ?.assumptions ?? []
                    ),
                    ...body.scenarioCost.assumptions
                ],
                evidence:
                    [
                        ...(
                            iterationAnalysis
                                ?.trajectory
                                ?.evidence ?? []
                        ),
                        ...body.scenarioCost
                            .evidence
                    ],
                confidence: {
                    best:
                        loopConfidence(
                            body.scenarioCost
                                .confidence.best,
                            iterationAnalysis
                        ),
                    worst:
                        loopConfidence(
                            body.scenarioCost
                                .confidence.worst,
                            iterationAnalysis
                        )
                }
            });
        const forNode =
            this.blockNodeFactory(
                NodeTypes.FOR_STATEMENT,
                statement.location,
                fullExpression,
                body.instructions,
                scenarioCost
            );

        const block =
            this.blockNodeFactory(
                "ForBlock",
                statement.location,
                fullExpression,
                [forNode],
                scenarioCost
            );
        const forBounds =
            this.loopBounds(
                statement,
                iterationAnalysis,
                body.executionBounds,
                (count, bodyExpression, side) => {
                    const cost = side === "low"
                        ? expression =>
                            this.lowerCost(expression)
                        : expression => expression;

                    return this.buildForExpression(
                        cost(initializerCost),
                        cost(conditionCost),
                        cost(incrementCost),
                        count,
                        bodyExpression,
                        iterationAnalysis
                    );
                },
                contexts
            );

        attachExecutionBounds(forNode, forBounds);
        attachExecutionBounds(block, forBounds);

        attachIterationAnalysis(
            forNode,
            iterationAnalysis
        );
        attachIterationAnalysis(
            block,
            iterationAnalysis
        );

        return block;
    }

    costNodeFactory(
        type,
        location,
        expression,
        scenarioCost = null
    ) {
        if (!scenarioCost && this.guiCostAnalysis?.calls.length) {
            scenarioCost = createUniformScenarioCost(expression, { assumptions: this.guiCostAnalysis.assumptions });
        }
        const node = new CostNode(
            type,
            location,
            expression,
            scenarioCost
        );

        attachExecutionBounds(
            node,
            this.leafBounds(
                expression,
                type === NodeTypes.RETURN_STATEMENT
                    ? ExecutionExit.ALWAYS
                    : ExecutionExit.NEVER
            )
        );

        return node;
    }

    // -----------------------------------------------------------------
    // Cotas de ejecución por oráculo (ver scenario/ExecutionBounds.js)
    // -----------------------------------------------------------------

    /**
     * Costo para una cota inferior. Las llamadas a funciones del usuario se
     * conservan: la clasificación las resuelve con el escenario `lower`, que
     * sólo usa cotas inferiores demostradas del llamado.
     */
    lowerCost(expression) {
        return expression;
    }

    leafBounds(expression, exit = ExecutionExit.NEVER) {
        return leafExecutionBounds(
            this.oracles,
            {
                low: this.lowerCost(expression),
                high: expression,
                exit
            }
        );
    }

    boundsOf(node) {
        return node.executionBounds ??
            this.leafBounds(
                node.costExpression ?? C
            );
    }

    sequenceBounds(prefixExpression, nodes) {
        return sequenceExecutionBounds(
            this.oracles,
            prefixExpression == null
                ? null
                : {
                    low: this.lowerCost(prefixExpression),
                    high: prefixExpression,
                    exit: ExecutionExit.NEVER
                },
            nodes.map(node => this.boundsOf(node))
        );
    }

    loopBounds(
        statement,
        iterationAnalysis,
        body,
        costWith,
        contexts = null
    ) {
        const facts = contexts ?? {
            entry: FactContext.empty(),
            invariant: FactContext.empty(),
            first: null
        };

        return loopExecutionBounds(
            this.oracles,
            {
                iterationsFor: oracle =>
                    this.iterationsFor(
                        statement,
                        iterationAnalysis,
                        oracle,
                        facts
                    ),
                // Si la primera vuelta sale de la función con seguridad, el
                // ciclo cuesta a lo más una vuelta.
                firstIterationExits: oracle =>
                    facts.first != null &&
                    statement?.body != null &&
                    exitsOnFirstIteration(
                        statement.body.statements,
                        oracle,
                        facts.first,
                        {
                            changedIn: node => this.changedIn(node),
                            isReachable: node =>
                                this.controlFlowAnalysis
                                    ?.isReachable(node) ??
                                true
                        }
                    ),
                costWith,
                body
            }
        );
    }

    /**
     * Iteraciones de un ciclo bajo un oráculo: mínimo, máximo y si se sabe
     * que entra al menos una vez.
     */
    iterationsFor(statement, analysis, baseOracle, contexts) {
        const zero = Cost.constant(0);
        const one = Cost.constant(1);
        // Las condiciones que valen en toda vuelta se evalúan sólo con los
        // hechos que el ciclo no modifica.
        const oracle =
            bindOracle(baseOracle, contexts.invariant);
        const entry =
            statement?.condition == null
                ? null
                : baseOracle.evaluate(
                    statement.condition,
                    contexts.entry
                );

        if (entry === false) {
            return { low: zero, high: zero, atLeastOne: false };
        }

        const entersOnce =
            entry === true ||
            analysis?.entryGuard === true;

        if (analysis == null || analysis.kind === "unknown") {
            if (
                statement != null &&
                runsOnceUnderOracle(statement, oracle)
            ) {
                return {
                    low: entersOnce ? one : zero,
                    high: one,
                    atLeastOne: entersOnce
                };
            }

            return {
                low: entersOnce ? one : zero,
                high: Cost.unknown(),
                atLeastOne: entersOnce
            };
        }

        let count = analysis.iterations;
        let tight = analysis.exitFreeTight === true;

        if (analysis.guard?.kind === "conjunction") {
            const truths = analysis.guard.atoms
                .filter(atom =>
                    atom !== analysis.guard.controlAtom
                )
                .map(atom => oracle.evaluate(atom));

            if (truths.includes(false)) {
                return { low: zero, high: zero, atLeastOne: false };
            }

            count = analysis.guard.controlIterations;
            tight =
                analysis.guard.controlTight &&
                truths.every(truth => truth === true);
        }

        return {
            low: tight ? count : zero,
            high: count,
            atLeastOne:
                entersOnce ||
                (
                    tight &&
                    growsWithInput(count) &&
                    dependsOnlyOnMeasures(
                        count,
                        this.inputFacts
                    )
                )
        };
    }

    blockNodeFactory(
        type,
        location,
        expression,
        instructions,
        scenarioCost = null
    ) {
        return new BlockCostNode(
            type,
            location,
            expression,
            instructions,
            scenarioCost
        );
    }
}

/**
 * Hechos de avance de un `para`: con incremento positivo la variable nunca
 * baja de su valor inicial (y con negativo nunca sube), siempre que el cuerpo
 * no la asigne ni cambie lo que mide su valor inicial.
 */
function forProgressFacts(statement, factsBefore, changed) {
    const variable = statement.initializer?.left;
    const increment = statement.increment;

    if (
        variable?.type !== NodeTypes.IDENTIFIER ||
        increment?.left?.type !== NodeTypes.IDENTIFIER ||
        increment.left.name !== variable.name ||
        assignedVariables(statement.body).has(variable.name)
    ) {
        return [];
    }

    const start = factsBefore.affineOf(statement.initializer.right);
    const step = toAffine(increment.right);

    if (start == null || step == null) {
        return [];
    }

    const stepCoefficients = Object.entries(step.coefficients);

    if (
        stepCoefficients.length !== 1 ||
        stepCoefficients[0][0] !== variable.name ||
        stepCoefficients[0][1] !== 1 ||
        step.constant === 0 ||
        Object.keys(start.coefficients).some(name => changed.has(name))
    ) {
        return [];
    }

    const difference = subtractAffine(
        { coefficients: { [variable.name]: 1 }, constant: 0 },
        start
    );

    return [{
        affine: step.constant > 0
            ? difference
            : scaleAffine(difference, -1),
        strict: false
    }];
}

function bindOracle(oracle, context) {
    return Object.freeze({
        id: oracle.id,
        label: oracle.label,
        evaluate: condition =>
            oracle.evaluate(condition, context)
    });
}

function negateCondition(condition) {
    return {
        type: NodeTypes.LOGICAL_NOT,
        operand: condition
    };
}

function assumeAll(context, conditions) {
    return conditions.reduce(
        (current, condition) => current.assume(condition),
        context
    );
}

function attachExecutionBounds(node, bounds) {
    if (bounds != null) {
        Object.defineProperty(
            node,
            "executionBounds",
            { value: bounds }
        );
    }

    return node;
}

/**
 * La expresión sólo depende de medidas de entrada: parámetros usados como
 * tamaños y longitudes de arreglos de entrada.
 */
function dependsOnlyOnMeasures(expression, facts) {
    if (expression == null || typeof expression !== "object") {
        return true;
    }

    if (expression.kind === CostExpressionKind.SYMBOL) {
        return (
            facts?.sizeParameters?.has(expression.name) === true ||
            facts?.arrayParameters?.has(expression.name) === true
        );
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        !["LONG", "floor", "ceil"].includes(expression.name)
    ) {
        return false;
    }

    if (expression.kind === CostExpressionKind.UNKNOWN) {
        return false;
    }

    return Object.entries(expression).every(([key, value]) =>
        key === "kind" ||
        (
            Array.isArray(value)
                ? value.every(item =>
                    dependsOnlyOnMeasures(item, facts)
                )
                : value == null ||
                    typeof value !== "object" ||
                    dependsOnlyOnMeasures(value, facts)
        )
    );
}

/**
 * Ciclo con bandera (`mientras cambio`): la primera instrucción del cuerpo
 * pone la bandera en FALSO y toda asignación que la vuelve a activar está en
 * una rama que el oráculo descarta. Entonces el ciclo hace una sola vuelta.
 */
function runsOnceUnderOracle(statement, oracle) {
    let condition = statement.condition;

    while (condition?.type === NodeTypes.GROUP_EXPRESSION) {
        condition = condition.expression;
    }

    if (condition?.type !== NodeTypes.IDENTIFIER) {
        return false;
    }

    const flag = condition.name;
    const [first, ...rest] = statement.body?.statements ?? [];

    if (
        first?.type !== NodeTypes.ASSIGNMENT ||
        first.left?.type !== NodeTypes.IDENTIFIER ||
        first.left.name !== flag ||
        first.right?.type !== NodeTypes.BOOLEAN_LITERAL ||
        first.right.value !== "FALSE"
    ) {
        return false;
    }

    return !reachableAssignment(rest, flag, oracle);
}

function reachableAssignment(statements, name, oracle) {
    for (const statement of statements ?? []) {
        switch (statement?.type) {
            case NodeTypes.ASSIGNMENT:
                if (
                    statement.left?.type === NodeTypes.IDENTIFIER &&
                    statement.left.name === name
                ) {
                    return true;
                }
                break;
            case NodeTypes.IF_STATEMENT: {
                const branches = [
                    [statement.condition, statement.thenBlock?.statements],
                    ...(statement.elseIfBranches ?? []).map(branch => [
                        branch.condition,
                        branch.block?.statements
                    ]),
                    [null, statement.elseBlock?.statements]
                ];

                for (const [condition, body] of branches) {
                    const truth = condition == null
                        ? true
                        : oracle.evaluate(condition);

                    if (
                        truth !== false &&
                        reachableAssignment(body, name, oracle)
                    ) {
                        return true;
                    }

                    if (truth === true) {
                        break;
                    }
                }
                break;
            }
            case NodeTypes.WHILE_STATEMENT:
            case NodeTypes.FOR_STATEMENT:
                if (
                    reachableAssignment(
                        statement.body?.statements,
                        name,
                        oracle
                    )
                ) {
                    return true;
                }
                break;
            default:
                break;
        }
    }

    return false;
}

function attachIterationAnalysis(
    node,
    analysis
) {
    if (analysis == null) {
        return node;
    }

    Object.defineProperty(
        node,
        "iterationAnalysis",
        {
            value: analysis
        }
    );

    return node;
}

/**
 * Confianza de un ciclo: no puede superar la de su número de iteraciones.
 * Un conteo que sólo acota por arriba (salidas tempranas, caminos con pasos
 * distintos) limita el ciclo a una cota superior.
 */
function loopConfidence(
    bodyConfidence,
    iterationAnalysis
) {
    if (
        iterationAnalysis?.kind === "unknown" ||
        bodyConfidence ===
            ScenarioCostConfidence.UNKNOWN
    ) {
        return ScenarioCostConfidence.UNKNOWN;
    }

    const iterationsTight =
        iterationAnalysis == null ||
        (
            (iterationAnalysis.boundKind ?? "tight") ===
                "tight" &&
            iterationAnalysis.pathAnalysis
                ?.hasEarlyExit !== true
        );

    if (
        iterationsTight ||
        bodyConfidence ===
            ScenarioCostConfidence.SYNTACTIC_BOUND
    ) {
        return bodyConfidence;
    }

    return ScenarioCostConfidence.UPPER_BOUND;
}

/**
 * Indica si alguna rama del condicional puede salir de la función.
 */
function branchesMayReturn(statement) {
    return [
        statement.thenBlock?.statements,
        ...(statement.elseIfBranches ?? []).map(
            branch => branch.block?.statements
        ),
        statement.elseBlock?.statements
    ].some(statements =>
        containsReturn(statements ?? [])
    );
}

function containsReturn(value) {
    if (Array.isArray(value)) {
        return value.some(containsReturn);
    }

    if (value == null || typeof value !== "object") {
        return false;
    }

    if (value.type === NodeTypes.RETURN_STATEMENT) {
        return true;
    }

    if (value.type === NodeTypes.FUNCTION_DECLARATION) {
        return false;
    }

    return Object.entries(value).some(([key, item]) =>
        key !== "location" &&
        item != null &&
        typeof item === "object" &&
        containsReturn(item)
    );
}

function combineScenarioConfidence(values) {
    const unique =
        new Set(values);

    if (
        unique.has(
            ScenarioCostConfidence.UNKNOWN
        )
    ) {
        return ScenarioCostConfidence.UNKNOWN;
    }

    unique.delete(
        ScenarioCostConfidence.EXACT
    );

    if (unique.size === 0) {
        return ScenarioCostConfidence.EXACT;
    }

    return unique.size === 1
        ? [...unique][0]
        : ScenarioCostConfidence.UNKNOWN;
}

function attachScenarioCostModel(
    report,
    roots
) {
    const records = [];

    for (const root of roots) {
        collectScenarioCostRecords(
            root,
            records
        );
    }

    Object.defineProperty(
        report,
        "scenarioCostAnalysis",
        {
            value:
                new ScenarioCostModel(
                    records
                )
        }
    );
}

function attachFunctionSemanticSummaryModel(
    report,
    model
) {
    Object.defineProperty(
        report,
        "functionSemanticSummaryAnalysis",
        {
            value: model
        }
    );
}

function collectScenarioCostRecords(
    node,
    records
) {
    records.push({
        node,
        cost: node.scenarioCost
    });

    for (
        const instruction
        of node.instructions ?? []
    ) {
        collectScenarioCostRecords(
            instruction,
            records
        );
    }
}

function containsCostCall(
    expression,
    name
) {
    if (
        expression?.kind == null
    ) {
        return false;
    }

    if (
        expression.kind === "call" &&
        expression.name === name
    ) {
        return true;
    }

    return Object.values(expression)
        .some(value => {
            if (Array.isArray(value)) {
                return value.some(item =>
                    containsCostCall(
                        item,
                        name
                    )
                );
            }

            return containsCostCall(
                value,
                name
            );
        });
}
