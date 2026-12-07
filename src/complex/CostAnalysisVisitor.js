import { ReportNode } from "./ReportNode.js";
import { CostNode } from "./CostNode.js";
import { BlockCostNode } from "./BlockCostNode.js";
import { ComplexAnalysisError } from "../errors/ComplexAnalysisError.js";
import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { formatCostExpression } from "./algebra/CostExpressionFormatter.js";
import { canonicalCostExpressionKey } from "./algebra/CostExpressionCanonicalizer.js";
import { simplifyCostExpression } from "./algebra/CostExpressionSimplifier.js";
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
import { indexGrowthScaleFacts } from "./recurrence/IndexGrowthMeasure.js";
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
    isInputMeasure,
    READ_ONLY_CALL_NAMES
} from "./scenario/InputWitness.js";
import {
    FactContext,
    assignedVariables,
    joinContexts,
    mayGrowArray
} from "./scenario/FactContext.js";
import { createFactEnvironment } from "./scenario/FactTransfer.js";
import { createUnknownIteration } from "./iteration/LoopProgressionAnalysis.js";
import {
    arrayEffects,
    lengthPreservingFunctions
} from "./function-semantics/SizeEffects.js";
import { lowerIterations } from "./iteration/RankingAnalysis.js";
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
        // Arreglos que pueden crecer en cada ciclo abierto (de afuera hacia
        // adentro): ver recordArrayGrowth.
        this.growthStack = [];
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
        this.factEnvironment =
            createFactEnvironment();
        this.factContext =
            FactContext.empty();
        this.oracleFacts = new Map();
        this.lengthPreservingCalls =
            lengthPreservingFunctions(ast);
        this.arrayEffects =
            arrayEffects(ast);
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
                        this.controlFlowAnalysis,
                    arrayEffects:
                        this.arrayEffects,
                    lengthPreservingCalls:
                        this.lengthPreservingCalls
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
        const previousEnvironment = this.factEnvironment;
        const previousOracleFacts = this.oracleFacts;

        this.oracleFacts = new Map();

        this.oracles =
            createInputWitnessOracles(statement);
        this.inputFacts =
            analyzeFunctionInputs(statement);

        const inputFacts = this.inputFacts;

        this.factEnvironment =
            createFactEnvironment({
                parameterArrays:
                    inputFacts.arrayParameters,
                readOnlyCalls: READ_ONLY_CALLS,
                lengthPreservingCalls:
                    this.lengthPreservingCalls,
                arrayEffects:
                    this.arrayEffects,
                isReachable: node =>
                    this.controlFlowAnalysis
                        ?.isReachable(
                            node?.normalizedFrom ?? node
                        ) ??
                    true,
                measures: name =>
                    isInputMeasure(name, inputFacts)
            });
        // Cada arreglo ordenable empieza con la identidad de orígenes. En una
        // recursión sobre un intervalo [p, r], la medida crece con la entrada:
        // a escala, r - p ≥ 1 (como n > 0 para una medida simple).
        const recurrenceMeasure =
            this.recurrenceInputAnalysis
                ?.getFunction?.(
                    "T" + statement.identifier.name
                )
                ?.measure ?? null;

        this.factContext =
            this.factEnvironment
                .empty()
                .withIdentity(
                    inputFacts.orderedArrays
                )
                .withInequalities(
                    recurrenceMeasure?.kind === "interval"
                        ? [{
                            affine: {
                                coefficients: {
                                    [recurrenceMeasure.upper]: 1,
                                    [recurrenceMeasure.lower]: -1
                                },
                                constant: -1
                            },
                            strict: false
                        }]
                        // Lo que falta de un arreglo (`LONG(A) - i`) también
                        // crece: a escala, i < LONG(A).
                        : recurrenceMeasure?.kind === "length"
                            ? [{
                                affine: {
                                    coefficients: {
                                        [`LONG(${recurrenceMeasure.array})`]: 1,
                                        [recurrenceMeasure.index]: -1
                                    },
                                    constant: -1
                                },
                                strict: false
                            }]
                            : indexGrowthScaleFacts(recurrenceMeasure)
                );

        try {
            return this.buildFunctionNode(statement);
        } finally {
            this.oracles = previousOracles;
            this.inputFacts = previousFacts;
            this.factContext = previousContext;
            this.factEnvironment = previousEnvironment;
            this.oracleFacts = previousOracleFacts;
        }
    }

    buildFunctionNode(statement) {
        // En una recursión, lo que sigue a un `si` cuyas ramas retornan sólo
        // se ejecuta en las demás ramas: así el peor caso toma el máximo de
        // las llamadas recursivas exclusivas en vez de sumarlas.
        const body =
            this.buildBlock(
                callsItself(statement)
                    ? normalizeEarlyReturns(
                        statement.body.statements
                    )
                    : statement.body.statements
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
        const parameterNames = new Set(
            (statement.parameters ?? [])
                .map(parameter => parameter.identifier?.name)
                .filter(Boolean)
        );

        // Variables locales: un costo que dependa de una sin valor conocido
        // no se expresa con las entradas (ver CostTreeClassification).
        Object.defineProperty(node, "localNames", {
            value: new Set(
                [...assignedVariables(statement.body)].filter(name =>
                    !parameterNames.has(name) &&
                    !name.startsWith("LONG(")
                )
            )
        });

        const highs = this.oracles.map(
            oracle => bounds[oracle.id].high
        );

        attachExecutionBounds(node, bounds);

        // Testigos con los que el cuerpo sale sin llamarse a sí mismo: para
        // una recursión, su costo es un mejor caso no recursivo.
        const selfCall = "T" + statement.identifier.name;
        const exitHighs = highs.filter(high =>
            !mentionsCall(high, selfCall)
        );

        Object.defineProperties(node, {
            boundedEarlyExit: {
                value:
                    exitHighs.length === 0
                        ? null
                        : this.buildFunctionExpression(
                            statement.identifier.name,
                            parameters,
                            exitHighs.length === 1
                                ? exitHighs[0]
                                : Cost.minimum(exitHighs)
                        )
            },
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

    /**
     * Un ciclo cuya guarda vuelve a evaluar `LONG(A)` no tiene un conteo fijo
     * si su cuerpo puede alargar `A`: escribir más allá del final agranda el
     * arreglo y el ciclo puede no terminar.
     */
    withoutGrowingBound(
        statement,
        iterationAnalysis,
        iterations,
        grown
    ) {
        const array = [...grown].find(name =>
            mentionsLength(statement?.condition, name)
        );

        if (array == null) {
            return { iterationAnalysis, iterations };
        }

        const analysis = createUnknownIteration(
            statement,
            "CLRS_ITERATION_BOUND_MUTATED",
            `El cuerpo puede escribir en ${array}[LONG(${array})] o más allá y alargar el arreglo: la guarda vuelve a evaluar LONG(${array}) y el ciclo puede no terminar.`,
            iterationAnalysis?.variable ?? null
        );

        return {
            iterationAnalysis: analysis,
            iterations: analysis.iterations
        };
    }

    /**
     * Antes de cada instrucción: si escribe un elemento fuera de lo que los
     * hechos garantizan dentro del arreglo, los ciclos que la contienen
     * pueden ver crecer ese arreglo.
     */
    recordArrayGrowth(statement) {
        if (this.growthStack.length === 0) {
            return;
        }

        const targets =
            statement?.type === NodeTypes.ASSIGNMENT
                ? [statement.left]
                : statement?.type === NodeTypes.READ_STATEMENT
                    ? statement.identifiers ?? []
                    : [];

        // Llamadas de la instrucción (las de instrucciones anidadas se
        // registran al visitarlas, con su contexto).
        const own =
            [
                NodeTypes.IF_STATEMENT,
                NodeTypes.WHILE_STATEMENT,
                NodeTypes.FOR_STATEMENT
            ].includes(statement?.type)
                ? [statement.condition, statement.initializer, statement.increment]
                : [statement];

        for (const name of this.factEnvironment?.resizedBy?.(own, this.factContext) ?? []) {
            for (const grown of this.growthStack) {
                grown.add(name);
            }
        }

        for (const target of targets) {
            if (
                target?.type === NodeTypes.ACCESS &&
                (
                    statement.type === NodeTypes.READ_STATEMENT ||
                    mayGrowArray(this.factContext, target)
                )
            ) {
                for (const grown of this.growthStack) {
                    grown.add(target.identifier.name);
                }
            }
        }
    }

    buildInstructions(statements = []) {
        const reachable =
            statements.filter(statement =>
                this.controlFlowAnalysis
                    ?.isReachable(
                        statement.normalizedFrom ??
                        statement
                    ) ??
                true
            );

        return reachable.map(statement => {
            this.recordArrayGrowth(statement);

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

        this.factContext =
            this.factEnvironment.step(
                statement,
                this.factContext
            );

        for (const [id, context] of this.oracleFacts) {
            this.oracleFacts.set(
                id,
                this.factEnvironment.step(statement, context)
            );
        }
    }

    /**
     * Símbolos cuyos hechos deja de valer un fragmento (un cuerpo de ciclo,
     * las ramas de un `si`).
     */
    changedIn(node) {
        return this.factEnvironment.changedIn(node);
    }

    /**
     * Oráculos que evalúan las condiciones con un contexto de hechos fijo.
     */
    oraclesIn(context, overrides = new Map()) {
        return this.oracles.map(oracle =>
            bindOracle(oracle, overrides.get(oracle.id) ?? context)
        );
    }

    /**
     * Hechos propios de los testigos que ya decidieron un `si`.
     *
     * Después de un `si`, los hechos compartidos son la unión de las ramas
     * (`m = i` o `m = l`). Un testigo que decide la condición sólo recorre
     * una rama: sus hechos son los del final de esa rama (`m = i` si con un
     * arreglo constante `A[l] > A[m]` es falso), y con ellos decide las
     * condiciones siguientes (`m != i`). Cada contexto propio vale para todas
     * las ejecuciones del testigo, porque todas toman esa rama. Dentro de un
     * ciclo los testigos vuelven a los hechos compartidos.
     */
    branchOracleFacts(statement, overrides, index) {
        const refined = new Map();

        for (const [id, context] of overrides) {
            refined.set(
                id,
                this.factEnvironment.branchContexts(
                    statement,
                    context
                )[index].context
            );
        }

        return refined;
    }

    joinOracleFacts(statement, before, factsBefore, branchEnds, branchOverrides) {
        const conditions = [
            statement.condition,
            ...statement.elseIfBranches.map(branch => branch.condition)
        ];
        const joined = new Map();

        for (const oracle of this.oraclesIn(factsBefore, before)) {
            const reachable = [];

            for (let index = 0; index < branchEnds.length; index++) {
                const condition = conditions[index] ?? null;
                const truth = condition == null
                    ? true
                    : oracle.evaluate(condition);

                if (truth === false) {
                    continue;
                }

                reachable.push(index);

                if (truth === true) {
                    break;
                }
            }

            if (reachable.length === 0) {
                continue;
            }

            const contexts = reachable.map(index =>
                branchOverrides[index].get(oracle.id) ?? branchEnds[index]
            );

            // Sin decisión y sin hechos propios previos, los compartidos
            // bastan.
            if (
                reachable.length === branchEnds.length &&
                !before.has(oracle.id)
            ) {
                continue;
            }

            joined.set(
                oracle.id,
                contexts.length === 1
                    ? contexts[0]
                    : joinContexts(contexts, factsBefore.measures)
            );
        }

        return joined;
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
        const oracleBefore = this.oracleFacts;
        const branchFacts =
            this.factEnvironment.branchContexts(
                statement,
                factsBefore
            );
        const branchEnds = [];
        const branchOverrides = [];

        this.factContext = branchFacts[0].context;
        this.oracleFacts =
            this.branchOracleFacts(statement, oracleBefore, 0);

        const ifBranch =
            this.buildBlockNode(
                NodeTypes.IF_STATEMENT,
                statement.location,
                ifConditionCost,
                statement.thenBlock.statements
            );

        branches.push(ifBranch.node);
        branchEnds.push(this.factContext);
        branchOverrides.push(this.oracleFacts);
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
                branchFacts[branchNumber - 1].context;
            this.oracleFacts =
                this.branchOracleFacts(statement, oracleBefore, branchNumber - 1);

            const branch =
                this.buildBlockNode(
                    "ElseIfStatement",
                    elseIf.condition.location,
                    prefixExpression,
                    elseIf.block.statements
                );

            branches.push(branch.node);
            branchEnds.push(this.factContext);
            branchOverrides.push(this.oracleFacts);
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
                branchFacts[branchFacts.length - 1].context;
            this.oracleFacts =
                this.branchOracleFacts(statement, oracleBefore, branchFacts.length - 1);

            const branch =
                this.buildBlockNode(
                    "ElseStatement",
                    statement.elseBlock
                        .location,
                    prefixExpression,
                    statement.elseBlock
                        .statements
                );

            if (statement.elseBlock.implicit === true) {
                // Rama `sino` que el código no escribe (ver
                // normalizeEarlyReturns): no corresponde a ninguna línea.
                Object.defineProperty(
                    branch.node,
                    "implicit",
                    { value: true }
                );
            }

            branches.push(branch.node);
            // Los hechos después del `si` también vienen del `sino`.
            branchEnds.push(this.factContext);
            branchOverrides.push(this.oracleFacts);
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

        if (!statement.elseBlock) {
            branchEnds.push(
                branchFacts[branchFacts.length - 1].context
            );
            branchOverrides.push(
                this.branchOracleFacts(statement, oracleBefore, branchFacts.length - 1)
            );
        }

        this.factContext =
            joinContexts(branchEnds, factsBefore.measures);
        this.oracleFacts =
            this.joinOracleFacts(
                statement,
                oracleBefore,
                factsBefore,
                branchEnds,
                branchOverrides
            );

        attachExecutionBounds(
            ifBlock,
            alternativeExecutionBounds(
                this.oraclesIn(factsBefore, oracleBefore),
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
        loopIterations,
        headerCost,
        statements,
        loopAnalysis = null,
        statement = null,
        contexts = null
    ) {
        this.growthStack.push(new Set());

        const body =
            this.buildBlock(statements);
        const {
            iterationAnalysis,
            iterations
        } = this.withoutGrowingBound(
            statement,
            loopAnalysis,
            loopIterations,
            this.growthStack.pop()
        );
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
                        floorBody(count, bodyExpression, side, iterationAnalysis),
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
        // Los hechos propios de los testigos no sobreviven a las vueltas.
        this.oracleFacts = new Map();
        const invariant =
            this.factEnvironment.loopHead(
                statement,
                factsBefore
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

        this.factContext =
            this.factEnvironment.loopExit(
                statement,
                invariant
            );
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
        let iterationAnalysis =
            this.iterationAnalysis
                ?.get(statement) ??
            null;
        let iterations =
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
        // Los hechos propios de los testigos no sobreviven a las vueltas.
        this.oracleFacts = new Map();
        const initialized =
            factsBefore.assign(
                statement.initializer?.left,
                statement.initializer?.right
            );
        const invariant =
            this.factEnvironment.loopHead(
                statement,
                initialized
            );
        const contexts = {
            entry: initialized,
            invariant,
            first:
                initialized.assume(
                    statement.condition
                )
        };

        this.factContext =
            invariant.assume(statement.condition);
        this.growthStack.push(new Set());

        const body =
            this.buildBlock(
                statement.body.statements
            );

        ({
            iterationAnalysis,
            iterations
        } = this.withoutGrowingBound(
            statement,
            iterationAnalysis,
            iterations,
            this.growthStack.pop()
        ));
        this.factContext =
            this.factEnvironment.loopExit(
                statement,
                invariant
            );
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
                        floorBody(count, bodyExpression, side, iterationAnalysis),
                        iterationAnalysis
                    );
                },
                contexts
            );

        attachExecutionBounds(forNode, forBounds);
        attachExecutionBounds(block, forBounds);
        attachControlVariable(forNode, statement.initializer?.left?.name);
        attachControlVariable(block, statement.initializer?.left?.name);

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

        const iterations = {};
        const bounds = loopExecutionBounds(
            this.oracles,
            {
                iterationsFor: oracle => {
                    const value = this.iterationsFor(
                        statement,
                        iterationAnalysis,
                        oracle,
                        facts
                    );

                    iterations[oracle.id] = Object.freeze({
                        low: value.low,
                        high: value.high
                    });

                    return value;
                },
                // Si la primera vuelta sale de la función con seguridad, el
                // ciclo cuesta a lo más una vuelta.
                firstIterationExits: oracle =>
                    facts.first != null &&
                    statement?.body != null &&
                    exitsOnFirstIteration(
                        statement.body.statements,
                        oracle,
                        facts.first,
                        this.factEnvironment
                    ),
                costWith,
                body
            }
        );

        // Vueltas por oráculo: la presentación las muestra como t_j.
        LOOP_ITERATIONS.set(bounds, Object.freeze(iterations));

        return bounds;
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

        if (analysis?.ranking != null) {
            return this.rankedIterationsFor(
                statement,
                analysis,
                baseOracle,
                contexts,
                entersOnce
            );
        }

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

        // Límite que crece pagado con marcas (CountingArgument): si el
        // testigo no entra en ninguna rama que lo incrementa, el límite queda
        // fijo y vale el conteo sin incrementos.
        if (
            analysis.counting != null &&
            analysis.counting.sites.every(site =>
                oracle.evaluate(site) === false
            )
        ) {
            count = analysis.counting.quiet;
            tight = analysis.counting.quietTight;
        }

        if (analysis.guard?.kind === "conjunction") {
            // Los demás átomos se evalúan cuando la guarda de control vale.
            const guarded =
                contexts.invariant.assume(
                    analysis.guard.controlAtom
                );
            const truths = analysis.guard.atoms
                .filter(atom =>
                    atom !== analysis.guard.controlAtom
                )
                .map(atom =>
                    baseOracle.evaluate(atom, guarded)
                );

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

    /**
     * Ciclo acotado por una función de rango: la cota superior vale para
     * cualquier oráculo; la inferior sale de los caminos que el oráculo no
     * descarta. Mientras ninguna holgura de la guarda se agote, el ciclo
     * sigue, y cada una baja a lo más lo que permiten esos caminos.
     */
    rankedIterationsFor(
        statement,
        analysis,
        baseOracle,
        contexts,
        entersOnce
    ) {
        const zero = Cost.constant(0);
        const ranking = analysis.ranking;
        const atHead =
            contexts.invariant.assume(statement.condition);
        const dataTruths = ranking.dataAtoms.map(atom =>
            baseOracle.evaluate(atom, atHead)
        );

        if (dataTruths.includes(false)) {
            return { low: zero, high: zero, atLeastOne: false };
        }

        // Las condiciones de un camino se evalúan a mitad de la vuelta: sólo
        // valen los hechos que el cuerpo no cambia.
        const midBody =
            atHead.kill([
                ...this.changedIn(statement.body),
                ...[...this.factEnvironment.writtenIn(statement.body)]
                    .map(name => `LONG(${name})`)
            ]);
        const feasible = ranking.paths.map(path =>
            path.conditions.every(condition =>
                baseOracle.evaluate(condition.node, midBody) !==
                    !condition.truth
            )
        );
        // Un contador exacto da el número de vueltas de toda ejecución.
        const low =
            ranking.exact
                ? analysis.iterations
                : dataTruths.every(truth => truth === true)
                    ? lowerIterations(ranking, feasible)
                    : null;

        return {
            low: low ?? zero,
            high: analysis.iterations,
            atLeastOne: entersOnce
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

function callsItself(functionNode) {
    const name = functionNode.identifier?.name;
    let found = false;
    const visit = value => {
        if (found || value == null || typeof value !== "object") {
            return;
        }

        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }

        if (
            value.type === NodeTypes.FUNCTION_CALL &&
            value.identifier?.name === name
        ) {
            found = true;
            return;
        }

        for (const [key, item] of Object.entries(value)) {
            if (key !== "location") {
                visit(item);
            }
        }
    };

    visit(functionNode.body);

    return found;
}

/**
 * `si C: ... retornar; resto` equivale a `si C: ... retornar sino: resto`:
 * el resto pasa a las ramas que no retornan. Los nodos originales se
 * conservan; el `si` sintético recuerda su origen para la alcanzabilidad.
 */
function normalizeEarlyReturns(statements) {
    for (let index = 0; index < statements.length - 1; index++) {
        const statement = statements[index];

        if (statement?.type !== NodeTypes.IF_STATEMENT) {
            continue;
        }

        const blocks = [
            statement.thenBlock,
            ...(statement.elseIfBranches ?? []).map(branch => branch.block)
        ];

        if (!blocks.some(block => alwaysReturns(block?.statements))) {
            continue;
        }

        const rest = statements.slice(index + 1);
        const extend = block => {
            const body = block == null
                ? rest
                : alwaysReturns(block.statements)
                    ? block.statements
                    : [...block.statements, ...rest];

            // Sin `sino` en el código, la rama sintética no tiene una línea
            // propia: abarca las instrucciones que siguen al `si`, que
            // conservan sus ubicaciones.
            return block == null
                ? {
                    type: NodeTypes.BLOCK,
                    statements: normalizeEarlyReturns(body),
                    location: spanOf(rest) ?? statement.location,
                    implicit: true
                }
                : {
                    type: NodeTypes.BLOCK,
                    statements: normalizeEarlyReturns(body),
                    location: block.location
                };
        };

        return [
            ...statements.slice(0, index),
            {
                type: NodeTypes.IF_STATEMENT,
                condition: statement.condition,
                thenBlock: extend(statement.thenBlock),
                elseIfBranches: (statement.elseIfBranches ?? []).map(branch => ({
                    ...branch,
                    block: extend(branch.block)
                })),
                elseBlock: extend(statement.elseBlock),
                location: statement.location,
                normalizedFrom: statement
            }
        ];
    }

    return statements;
}

function spanOf(statements) {
    const first = statements[0]?.location;
    const last = statements.at(-1)?.location;

    return first == null || last == null
        ? null
        : {
            startLine: first.startLine,
            startColumn: first.startColumn,
            endLine: last.endLine,
            endColumn: last.endColumn
        };
}

function alwaysReturns(statements) {
    const last = statements?.at?.(-1);

    if (last?.type === NodeTypes.RETURN_STATEMENT) {
        return true;
    }

    return last?.type === NodeTypes.IF_STATEMENT &&
        last.elseBlock != null &&
        alwaysReturns(last.thenBlock?.statements) &&
        (last.elseIfBranches ?? []).every(branch =>
            alwaysReturns(branch.block?.statements)
        ) &&
        alwaysReturns(last.elseBlock.statements);
}

function mentionsCall(expression, name) {
    if (expression == null || typeof expression !== "object") {
        return false;
    }

    if (Array.isArray(expression)) {
        return expression.some(item => mentionsCall(item, name));
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        expression.name === name
    ) {
        return true;
    }

    return Object.values(expression).some(value =>
        mentionsCall(value, name)
    );
}

function bindOracle(oracle, context) {
    return Object.freeze({
        id: oracle.id,
        label: oracle.label,
        evaluate: condition =>
            oracle.evaluate(condition, context)
    });
}

const LOOP_ITERATIONS = new WeakMap();

/**
 * Cuerpo para las cotas de un ciclo con un número de vueltas dado. Si el
 * cuerpo depende de la variable de control, la agregación lo suma a lo largo
 * de toda la trayectoria del análisis, sin mirar cuántas vueltas se le pasan.
 * Con menos vueltas que esa trayectoria (0 si un testigo sale de inmediato):
 *
 * - en el piso, la suma sería falsa: se cuenta sólo la guarda de cada vuelta,
 *   un piso válido porque el cuerpo no cuesta menos que cero;
 * - en el techo, la suma completa sigue acotando, salvo con 0 vueltas, donde
 *   el cuerpo no se ejecuta.
 */
function floorBody(count, bodyExpression, side, iterationAnalysis) {
    const full = iterationAnalysis?.iterations ?? null;
    const variable = iterationAnalysis?.transition?.variable ?? null;
    const none = simplifyCostExpression(count);

    if (
        side === "high" &&
        none.kind === CostExpressionKind.CONSTANT &&
        none.value === 0
    ) {
        return Cost.constant(0);
    }

    if (
        side !== "low" ||
        full == null ||
        variable == null ||
        !mentionsCostSymbol(bodyExpression, variable) ||
        canonicalCostExpressionKey(simplifyCostExpression(count)) ===
            canonicalCostExpressionKey(simplifyCostExpression(full))
    ) {
        return bodyExpression;
    }

    return Cost.constant(0);
}

function mentionsCostSymbol(expression, name) {
    if (expression == null || typeof expression !== "object") {
        return false;
    }

    if (expression.kind === CostExpressionKind.SYMBOL) {
        return expression.name === name;
    }

    return Object.values(expression).some(value =>
        Array.isArray(value)
            ? value.some(item => mentionsCostSymbol(item, name))
            : value?.kind != null && mentionsCostSymbol(value, name)
    );
}

function attachExecutionBounds(node, bounds) {
    if (bounds != null) {
        Object.defineProperty(
            node,
            "executionBounds",
            { value: bounds }
        );

        if (LOOP_ITERATIONS.has(bounds)) {
            Object.defineProperty(
                node,
                "executionIterations",
                { value: LOOP_ITERATIONS.get(bounds) }
            );
        }
    }

    return node;
}

function mentionsLength(node, array) {
    if (node == null || typeof node !== "object") {
        return false;
    }

    if (
        node.type === NodeTypes.FUNCTION_CALL &&
        node.identifier?.name === "LONG" &&
        node.arguments?.[0]?.type === NodeTypes.IDENTIFIER &&
        node.arguments[0].name === array
    ) {
        return true;
    }

    return Object.values(node).some(value =>
        Array.isArray(value)
            ? value.some(item => mentionsLength(item, array))
            : value != null && typeof value === "object" && mentionsLength(value, array)
    );
}

function attachControlVariable(node, name) {
    if (typeof name === "string") {
        Object.defineProperty(
            node,
            "controlVariable",
            { value: name }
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
