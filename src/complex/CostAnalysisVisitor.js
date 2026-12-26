import { amortizedLoopWork } from "./summation/AmortizedLoopWork.js";
import { stateSpaceOracles } from "./iteration/StateSpaceAnalysis.js";
import { shapeContracts } from "./function-semantics/ResultShape.js";
import { ReportNode } from "./ReportNode.js";
import { analyzeReferences } from "./control-flow/ReferenceAnalysis.js";
import { containerParameters, MeasureStability } from "./iteration/MeasureStability.js";
import { structuralMeasures } from "./iteration/StructuralMeasures.js";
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
import { StandardFunctionName as S, isLengthSymbol } from "../standard-library/LibraryNames.js";
import { isolateShadowedFunctions } from "./LibraryShadowing.js";
import { isEntryCopy, separateEntryValues } from "./ParameterEntryValues.js";

import { analyzeGuiCosts } from "./gui/GuiCostAnalysis.js";
import { callTerms, expressionCost } from "./CostCallExpressions.js";
import { staticTruth } from "./ir/ExpressionEvaluation.js";
import { aggregateLoopIterations } from "./summation/LoopCostAggregation.js";
import { growsWithInput, haveUniformTightOrder } from "./asymptotic/UniformOrder.js";
import { CostExpressionKind } from "./algebra/CostExpression.js";
import { indexGrowthScaleFacts } from "./recurrence/IndexGrowthMeasure.js";
import {
    alternativeExecutionBounds,
    createExecutionBounds,
    ExecutionExit,
    leafExecutionBounds,
    loopExecutionBounds,
    sequenceExecutionBounds
} from "./scenario/ExecutionBounds.js";
import {
    analyzeFunctionInputs,
    functionInputs,
    createInputWitnessOracles,
    READ_ONLY_CALL_NAMES
} from "./scenario/InputWitness.js";
import {
    FactContext,
    assignedVariables,
    lengthSymbol,
    joinContexts
} from "./scenario/FactContext.js";
import { createFactEnvironment } from "./scenario/FactTransfer.js";
import { loopGuardResolver } from "./scenario/LoopInvariants.js";
import {
    arrayEffects,
    lengthPreservingFunctions
} from "./function-semantics/SizeEffects.js";
import { lowerAdditiveIterations, lowerIterations } from "./iteration/RankingAnalysis.js";
import { exitsOnFirstIteration } from "./scenario/FirstIteration.js";
import { COST_UNIT } from "./algebra/CostUnit.js";
import { callSiteData, derivedNames, scaleDecidedParameters } from "./scenario/WitnessTransfer.js";
import { measuredParameters } from "./recurrence/LevelToll.js";
import { mentionsCall } from "./algebra/CostExpressionSymbols.js";

const READ_ONLY_CALLS = new Set(READ_ONLY_CALL_NAMES);

const C = COST_UNIT;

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

    /**
     * @param {any} ast
     * @param {{ semanticModel?: import("../semantic/SemanticModel.js").SemanticModel|null }} [options]
     * El modelo semántico del mismo AST. Hace falta en un programa de varios
     * archivos: cada uno puede ver una versión distinta de una función.
     */
    costAnalysis(ast, { semanticModel = null } = {}) {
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

        // Una función del usuario con nombre de biblioteca gana en CLRS: el
        // motor la analiza con su cuerpo y nunca con la regla incorporada.
        ast = isolateShadowedFunctions(ast, semanticModel);

        this.guiCostAnalysis = analyzeGuiCosts(
            ast,
            semanticModel?.linkage
        );
        // El valor de entrada de un parámetro que la función reasigna es una
        // medida distinta de su valor actual.
        ast = separateEntryValues(ast);
        this.oracles =
            createInputWitnessOracles(null).slice(0, 1);
        this.inputFacts =
            analyzeFunctionInputs(null);
        this.factContext =
            FactContext.empty();
        this.oracleFacts = new Map();
        this.lengthPreservingCalls =
            lengthPreservingFunctions(ast);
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
        this.references = analyzeReferences(ast, this.controlFlowAnalysis);
        this.functions = new Map(ast.statements.filter(node => node.type === NodeTypes.FUNCTION_DECLARATION)
            .map(node => [node.identifier.name, node]));
        const shapes = shapeContracts(ast, READ_ONLY_CALLS, this.functionSemanticSummaryAnalysis);
        this.readOnlyFunctions = shapes.readOnly;
        this.structuralMeasures = structuralMeasures(ast, shapes.readOnly, shapes.shapes);
        this.measures = new MeasureStability(this.functions, this.references, [], new Map(), this.structuralMeasures);
        this.arrayEffects = arrayEffects(ast, this.references);
        this.returnRanges = new Map((this.functionSemanticSummaryAnalysis?.all?.() ?? [])
            .filter(summary => summary.returnRange)
            .map(summary => [summary.name, { parameters: summary.parameters, range: summary.returnRange }]));
        this.factEnvironment = createFactEnvironment({
            references: this.references,
            arrayEffects: this.arrayEffects,
            returnRanges: this.returnRanges,
            readOnlyCalls: READ_ONLY_CALLS
        });
        this.iterationAnalysis =
            this.iterationAnalyzer
                .analyze(ast, {
                    functionSummaryResolver:
                        this
                            .functionSemanticSummaryAnalysis,
                    structuralLengths: this.structuralMeasures.lengths,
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

        this.inputs = functionInputs(this.functions, this.controlFlowAnalysis, name =>
            measuredParameters(this.recurrenceInputAnalysis.getFunction("T" + name)?.measure)
        );
        this.iterationCorrections = new Map();
        this.stateSpaces = new WeakMap();
        // Costo de cada llamada del programa, con sus argumentos resueltos.
        this.callCosts = new WeakMap();
        const nodes = this.buildInstructions(ast.statements).filter(Boolean);

        this.iterationAnalysis = this.iterationAnalysis?.withCorrections?.(this.iterationCorrections)
            ?? this.iterationAnalysis;
        const report =
            new ReportNode(
                nodes,
                this.iterationAnalysis,
                this.recurrenceInputAnalysis,
                this.controlFlowAnalysis
            );

        Object.defineProperty(report, "references", { value: this.references });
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

    knownTruth(node) {
        return this.controlFlowAnalysis?.createResolverBefore(node)?.flowTruth(node) ?? null;
    }

    getFunctionCalls(statement) {
        const terms = callTerms(statement, {
            library: this.measures.library,
            argumentSizes: this.measures.argumentSizes,
            knownTruth: node => this.knownTruth(node),
            guiCostAnalysis: this.guiCostAnalysis,
            recurrenceInputAnalysis: this.recurrenceInputAnalysis,
            callArgumentResolver: this.callArgumentResolver
        });

        for (const { node, expression } of terms) {
            this.callCosts.set(node, expression);
        }

        return terms;
    }

    buildInstructionExpression(statement, context = this.factContext, base = C) {
        const terms = this.getFunctionCalls(statement);
        return expressionCost(base, terms, this.oraclesIn(context, this.oracleFacts));
    }

    expressionScenario(cost, assumptions = []) {
        if (cost.low === cost.high) return createUniformScenarioCost(cost.high, { assumptions });
        return createScenarioCost({
            best: cost.low,
            worst: cost.high,
            assumptions,
            evidence: ["El trabajo puede variar con el cortocircuito o los datos examinados por la biblioteca."],
            confidence: {
                best: ScenarioCostConfidence.LOWER_BOUND,
                worst: ScenarioCostConfidence.UPPER_BOUND
            }
        });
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
            this.buildInstructionExpression(statement)
        );
    }

    /**
     * Genera una declaración de función o procedimiento.
     *
     * @param {any} statement
     */
    functionsDeclaration(statement) {
        const previousMeasures = this.measures;
        const previousOracles = this.oracles;
        const previousFacts = this.inputFacts;
        const previousContext = this.factContext;
        const previousEnvironment = this.factEnvironment;
        const previousLoopTruth = this.loopTruth;
        const previousReturnFacts = this.useReturnFacts;
        const previousOracleFacts = this.oracleFacts;

        this.oracleFacts = new Map();

        const ir = this.controlFlowAnalysis?.getFunction(statement)?.ir;
        this.inputFacts = this.inputs.get(statement) ?? analyzeFunctionInputs(statement, ir);
        this.oracles = stateSpaceOracles(statement, this.functions,
            createInputWitnessOracles(statement, this.inputFacts), this.stateSpaces);

        const inputFacts = this.inputFacts;
        this.measures = new MeasureStability(this.functions, this.references,
            containerParameters(statement), inputFacts.stableRows,
            this.structuralMeasures);

        const factOptions = {
            references: this.references,
            parameterArrays: inputFacts.arrayParameters,
            readOnlyCalls: READ_ONLY_CALLS,
            lengthPreservingCalls: this.lengthPreservingCalls,
            returnRanges: this.returnRanges,
            arrayEffects: this.arrayEffects,
            isReachable: node => this.controlFlowAnalysis?.isReachable(node?.normalizedFrom ?? node) ?? true
        };
        this.factEnvironment = createFactEnvironment({
            ...factOptions,
            measures: inputFacts.measures
        });
        this.loopTruth = loopGuardResolver(statement.body.statements, ir?.loops ?? [],
            () => createFactEnvironment(factOptions));
        // Cada arreglo ordenable empieza con la identidad de orígenes. En una
        // recursión sobre un intervalo [p, r], la medida crece con la entrada:
        // a escala, r - p ≥ 1 (como n > 0 para una medida simple).
        const recurrenceMeasure =
            this.recurrenceInputAnalysis
                ?.getFunction?.(
                    "T" + statement.identifier.name
                )
                ?.measure ?? null;

        // Las hipótesis de escala de una recursión describen el descenso,
        // no la entrada base. No usarlas para quitar líneas alcanzables.
        this.useReturnFacts = !recurrenceMeasure && this.controlFlowAnalysis?.getFunction(statement)
            ?.callSites.some(site => this.returnRanges.has(site.name));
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
                        // Lo que falta de un arreglo (`Longitud(A) - i`) también
                        // crece: a escala, i < Longitud(A).
                        : recurrenceMeasure?.kind === "length"
                            ? [{
                                affine: {
                                    coefficients: {
                                        [lengthSymbol(recurrenceMeasure.array)]: 1,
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
            this.measures = previousMeasures;
            this.factContext = previousContext;
            this.factEnvironment = previousEnvironment;
            this.loopTruth = previousLoopTruth;
            this.useReturnFacts = previousReturnFacts;
            this.oracleFacts = previousOracleFacts;
        }
    }

    buildFunctionNode(statement) {
        // En una recursión, lo que sigue a un `si` cuyas ramas retornan sólo
        // se ejecuta en las demás ramas: así el peor caso toma el máximo de
        // las llamadas recursivas exclusivas en vez de sumarlas.
        const body =
            this.buildBlock(
                this.controlFlowAnalysis?.getFunction(statement)?.callSites.some(site => site.name === statement.identifier.name)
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
        const euclidean = this.stateSpaces.get(statement)?.euclidean;
        if (euclidean) Object.defineProperty(node, "euclidean", { value: euclidean });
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
                    !isLengthSymbol(name)
                )
            )
        });

        const highs = this.oracles.map(
            oracle => bounds[oracle.id].high
        );

        attachExecutionBounds(node, bounds);
        // La fórmula de instrucciones permanece intacta. Sólo se proyectan
        // en el resumen de orden los ciclos certificados del nivel actual.
        const proofs = body.instructions.map(child => child.amortized).filter(Boolean);
        if (proofs.length && scenarioCost.worst.kind === CostExpressionKind.EQUATION) {
            const high = Cost.sum(body.instructions.map(child => child.amortized?.high ?? child.scenarioCost.worst));
            Object.defineProperty(node, "amortized", { value: Object.freeze({
                high: this.buildFunctionExpression(statement.identifier.name, parameters, high),
                evidence: Object.freeze(proofs.flatMap(proof => proof.evidence)),
                rules: Object.freeze([...new Set(proofs.flatMap(proof => proof.rules))])
            }) });
        }

        // Testigos con los que el cuerpo sale sin llamarse a sí mismo: para
        // una recursión, su costo es un mejor caso no recursivo.
        const selfCall = "T" + statement.identifier.name;
        const exitHighs = highs.filter(high =>
            !mentionsCall(high, selfCall)
        );

        Object.defineProperties(node, {
            earlyExitOracles: {
                value: Object.freeze(this.oracles.filter((oracle, index) =>
                    !mentionsCall(highs[index], selfCall)
                ))
            },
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
            // El mismo sin los arreglos ordenados, que se siguen suponiendo que
            // las posiciones crecen: vale también si un argumento es constante.
            steadyBest: {
                value: this.buildFunctionExpression(
                    statement.identifier.name,
                    parameters,
                    Cost.minimum(this.oracles
                        .filter(({ id }) => !id.startsWith("orden-"))
                        .map(({ id }) => bounds[id].high))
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
            entrySymbols: {
                value: new Set([
                    ...this.inputFacts.sizeParameters, ...this.inputFacts.valueParameters,
                    ...this.inputFacts.freeScalars, ...this.inputFacts.freeFlags,
                    ...[...this.inputFacts.lookupArrays].map(lengthSymbol)
                ])
            },
            inputData: {
                value: Object.freeze({
                    parameters: Object.freeze([...parameterNames]),
                    inputs: this.inputFacts
                })
            },
            functionName: { value: statement.identifier.name },
            scaleDecided: { value: scaleDecidedParameters(statement, this.inputFacts) },
            derivedNames: { value: derivedNames(statement) },
            dataSites: {
                value: callSiteData(statement, this.functions, item =>
                    item.type === NodeTypes.FUNCTION_CALL && this.readOnlyFunctions.has(item.identifier.name)
                        ? new Set()
                        : this.factEnvironment.writtenIn(item),
                call => this.callCosts.get(call) ?? null)
            },
            callSites: { value: this.controlFlowAnalysis?.getFunction(statement)?.callSites ?? [] },
            hasUserCalls: {
                value: this.controlFlowAnalysis?.getFunction(statement)?.callSites
                    .some(site => this.functions.has(site.name)) ?? false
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

        return mentionsCall(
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
            this.buildInstructionExpression(statement.identifiers)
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
            this.buildInstructionExpression(statement, this.factContext, null)
        );
    }

    finishLoop(statement, analysis, iterations) {
        const stable = this.measures.finish(analysis);
        const corrected = this.stateSpaces.get(statement)?.analysis ?? stable;
        if (corrected === analysis) return { iterationAnalysis: analysis, iterations };
        this.iterationCorrections.set(statement, corrected);
        return { iterationAnalysis: corrected, iterations: corrected.iterations };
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
            if (statement.type === NodeTypes.FUNCTION_DECLARATION) return this.visit(statement);
            this.measures.record(statement, this.factEnvironment, this.factContext);

            const node = isEntryCopy(statement) ? null : this.visit(statement);

            this.advanceFacts(statement);

            return node;
        }).filter(Boolean);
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
        statements
    ) {
        const instructions =
            this.buildInstructions(
                statements
            );
        const scenarioCost =
            this.buildBlockScenario(
                this.expressionScenario(prefixExpression),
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

        Object.defineProperty(node, "conditionPrefix", { value: prefixExpression });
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
        const factsBefore = this.factContext;
        const oracleBefore = this.oracleFacts;
        const oracles = this.oraclesIn(factsBefore, oracleBefore);
        const conditions = [statement.condition, ...statement.elseIfBranches.map(branch => branch.condition)];
        const truths = conditions.map(condition =>
            staticTruth(condition, node => this.knownTruth(node)) ??
            this.loopTruth?.(condition, factsBefore) ??
            (this.useReturnFacts ? factsBefore.comparison(condition) : null)
        );
        const selected = truths.indexOf(true);
        const reachable = index => (selected < 0 || index <= selected) && truths[index] !== false;
        const conditionCalls = this.getFunctionCalls(statement.condition);
        let branchNumber = 1;
        const ifConditionCost = this.buildConditionCost(branchNumber, conditionCalls, oracles);
        const branchFacts =
            this.factEnvironment.branchContexts(
                statement,
                factsBefore
            );
        const branchEnds = [];
        const branchOverrides = [];
        const nextBranch = this.measures.branch();

        this.factContext = branchFacts[0].context;
        this.oracleFacts =
            this.branchOracleFacts(statement, oracleBefore, 0);

        const ifBranch =
            this.buildBlockNode(
                NodeTypes.IF_STATEMENT,
                statement.location,
                ifConditionCost,
                reachable(0) ? statement.thenBlock.statements : []
            );

        branches.push(ifBranch.node);
        branchEnds.push(this.factContext);
        branchOverrides.push(this.oracleFacts);

        for (const elseIf of statement.elseIfBranches) {
            if (selected < 0 || branchNumber <= selected) {
                conditionCalls.push(...this.getFunctionCalls(elseIf.condition));
            }
            branchNumber++;
            const prefixExpression = this.buildConditionCost(branchNumber, conditionCalls, oracles);
            this.factContext =
                branchFacts[branchNumber - 1].context;
            nextBranch(false);
            this.oracleFacts =
                this.branchOracleFacts(statement, oracleBefore, branchNumber - 1);

            const branch =
                this.buildBlockNode(
                    "ElseIfStatement",
                    elseIf.condition.location,
                    prefixExpression,
                    reachable(branchNumber - 1) ? elseIf.block.statements : []
                );

            branches.push(branch.node);
            branchEnds.push(this.factContext);
            branchOverrides.push(this.oracleFacts);
        }

        if (statement.elseBlock) {
            const prefixExpression = this.buildConditionCost(branchNumber, conditionCalls, oracles);
            this.factContext =
                branchFacts[branchFacts.length - 1].context;
            nextBranch(false);
            this.oracleFacts =
                this.branchOracleFacts(statement, oracleBefore, branchFacts.length - 1);

            const branch =
                this.buildBlockNode(
                    "ElseStatement",
                    statement.elseBlock
                        .location,
                    prefixExpression,
                    selected < 0 ? statement.elseBlock.statements : []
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
        }

        nextBranch(true);
        const fallthrough = statement.elseBlock == null && selected < 0
            ? this.buildConditionCost(branchNumber, conditionCalls, oracles)
            : null;

        const active = branches.filter((_, index) => reachable(index));
        const worstExpressions = active.map(branch => branch.costExpression);
        if (fallthrough && !reachable(branches.length - 1)) worstExpressions.push(fallthrough.high);
        const blockExpression = worstExpressions.length === 1
            ? worstExpressions[0] : Cost.maximum(worstExpressions);
        const bestExpressions = [
            ...active.map(
                branch =>
                    branch.scenarioCost.best
            ),
            ...(
                fallthrough == null
                    ? []
                    : [fallthrough.low]
            )
        ];
        const branchAssumptions =
            active.flatMap(
                branch =>
                    branch
                        .scenarioCost
                        .assumptions
            );
        const branchEvidence =
            active.flatMap(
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
                : [fallthrough.high];
        const worstUniform =
            sharedContinuation &&
            haveUniformTightOrder([
                ...worstExpressions,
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
                        : "Se comparan los costos de las ramas. Por sí solos no demuestran que alguna entrada alcance cada extremo.",
                    ...branchEvidence
                ],
                confidence: {
                    best:
                        bestUniform
                            ? combineScenarioConfidence([
                                ...active.map(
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
                                ...active.map(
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

        const callBranches = branches.map((branch, index) => ({
            condition: conditions[index] ?? null,
            prefix: branch.conditionPrefix,
            instructions: branch.instructions
        }));
        if (fallthrough) callBranches.push({ condition: null, prefix: fallthrough, instructions: [] });
        Object.defineProperty(ifBlock, "callBranches", { value: callBranches });

        attachExecutionBounds(
            ifBlock,
            alternativeExecutionBounds(
                oracles,
                [
                    ...branches.map((branch, index) => ({
                        condition:
                            truths[index] === true ? null : conditions[index] ?? null,
                        bounds: this.boundsOf(branch)
                    })).filter((_, index) => reachable(index)),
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
        functionCalls,
        oracles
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

        return expressionCost(baseCost, functionCalls, oracles);
    }

    buildLoopExpression(
        loop,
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
                loop,
                iterations,
                iterationWork,
                iterationAnalysis,
                this.functionSemanticSummaryAnalysis,
                this.functions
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
        this.measures.begin(statement, this.factEnvironment, this.factContext);

        const body =
            this.buildBlock(statements);
        const {
            iterationAnalysis,
            iterations
        } = this.finishLoop(statement, loopAnalysis, loopIterations);
        const scenarioCost =
            createScenarioCost({
                best:
                    this.buildLoopExpression(
                        statement,
                        iterations,
                        headerCost.low,
                        body.scenarioCost.best,
                        iterationAnalysis
                    ),
                worst:
                    this.buildLoopExpression(
                        statement,
                        iterations,
                        headerCost.high,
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
                (count, bodyExpression, side, oracle) =>
                    this.buildLoopExpression(
                        statement,
                        count,
                        headerCost.at(oracle)[side],
                        floorBody(count, bodyExpression, side, iterationAnalysis),
                        iterationAnalysis
                    ),
                contexts
            );

        attachExecutionBounds(node, executionBounds);

        return {
            node,
            iterationAnalysis,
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
        const factsBefore = this.factContext;
        // Los hechos propios de los testigos no sobreviven a las vueltas.
        this.oracleFacts = new Map();
        const invariant =
            this.factEnvironment.loopHead(
                statement,
                factsBefore
            );
        const conditionCost = this.buildInstructionExpression(statement.condition, invariant);
        const contexts = {
            entry: factsBefore,
            lengths: this.measures.state.lengths,
            invariant,
            first: this.factEnvironment.afterGuard(factsBefore, statement.condition)
        };

        this.factContext =
            this.factEnvironment.afterGuard(invariant, statement.condition);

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
            loop.iterationAnalysis
        );
        attachIterationAnalysis(
            block,
            loop.iterationAnalysis
        );

        return block;
    }

    buildForExpression(
        loop,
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
                loop,
                iterations,
                Cost.sum([
                    incrementCost,
                    Cost.group(bodyExpression)
                ]),
                iterationAnalysis,
                this.functionSemanticSummaryAnalysis,
                this.functions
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
        const initializerCost = this.buildInstructionExpression(statement.initializer);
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
        const conditionCost = this.buildInstructionExpression(statement.condition, invariant);
        const incrementCost = this.buildInstructionExpression(statement.increment, invariant);
        const contexts = {
            entry: initialized,
            lengths: this.measures.state.lengths,
            invariant,
            first: this.factEnvironment.afterGuard(initialized, statement.condition)
        };

        this.factContext =
            this.factEnvironment.afterGuard(invariant, statement.condition);
        this.measures.begin(statement, this.factEnvironment, this.factContext);

        const body =
            this.buildBlock(
                statement.body.statements
            );

        ({
            iterationAnalysis,
            iterations
        } = this.finishLoop(statement, iterationAnalysis, iterations));
        this.factContext =
            this.factEnvironment.loopExit(
                statement,
                invariant
            );
        const fullExpression =
            this.buildForExpression(
                statement,
                initializerCost.high,
                conditionCost.high,
                incrementCost.high,
            iterations,
            body.costExpression,
            iterationAnalysis
            );
        const scenarioCost =
            createScenarioCost({
                best:
                    this.buildForExpression(
                        statement,
                        initializerCost.low,
                        conditionCost.low,
                        incrementCost.low,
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
                (count, bodyExpression, side, oracle) => {
                    const cost = expression => expression.at(oracle)[side];

                    return this.buildForExpression(
                        statement,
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

    costNodeFactory(type, location, cost) {
        const node = new CostNode(
            type,
            location,
            cost.high,
            this.expressionScenario(cost, this.guiCostAnalysis?.assumptions)
        );
        attachExecutionBounds(node, this.leafBounds(cost,
            type === NodeTypes.RETURN_STATEMENT ? ExecutionExit.ALWAYS : ExecutionExit.NEVER));
        return node;
    }

    leafBounds(cost, exit = ExecutionExit.NEVER) {
        return createExecutionBounds(this.oracles, oracle => ({ ...cost.at(oracle), exit }));
    }

    boundsOf(node) {
        const cost = node.costExpression ?? C;
        return node.executionBounds ?? leafExecutionBounds(this.oracles, { low: cost, high: cost });
    }

    sequenceBounds(prefix, nodes) {
        const items = nodes.map(node => this.boundsOf(node));
        if (prefix != null) items.unshift(this.leafBounds(prefix));
        return sequenceExecutionBounds(this.oracles, null, items);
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
        let bounds = loopExecutionBounds(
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

        const space = this.stateSpaces.get(statement);
        const proof = space?.work ?? amortizedLoopWork({
            loop: statement, analysis: iterationAnalysis,
            entry: facts.entry, lengths: facts.lengths,
            inputs: this.inputFacts, functions: this.functions, references: this.references,
            writtenArrays: () => this.factEnvironment.writtenIn(statement.body),
            analysisOf: loop => this.iterationCorrections.get(loop) ?? this.iterationAnalysis?.get(loop)
        });
        if (proof) {
            bounds = createExecutionBounds(this.oracles, oracle => {
                const { low, high } = space?.costs?.get(oracle.id) ?? proof;
                return { low, high, exit: ExecutionExit.NEVER };
            });
            AMORTIZED_WORK.set(bounds, proof);
        }
        // Vueltas por oráculo: la presentación las muestra como t_j.
        LOOP_ITERATIONS.set(bounds, Object.freeze(iterations));

        return bounds;
    }

    /**
     * Iteraciones de un ciclo bajo un oráculo: mínimo, máximo y si se sabe
     * que entra al menos una vez.
     */
    iterationsFor(statement, analysis, baseOracle, contexts) {
        const certified = this.stateSpaces.get(statement)?.counts?.get(baseOracle.id);
        if (certified?.high) return certified;
        if (certified && analysis?.termination?.guaranteed && analysis.kind !== "unknown") {
            return { ...certified, high: analysis.iterations };
        }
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
            low: tight ? count : lowerAdditiveIterations(analysis) ?? zero,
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
            this.factEnvironment.afterGuard(contexts.invariant, statement.condition);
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
                    .map(name => lengthSymbol(name))
            ]);
        const feasible = ranking.paths.map(path =>
            path.conditions.every(condition =>
                baseOracle.evaluate(condition.node, midBody) !==
                    !condition.truth
            )
        );
        // Si todo camino posible bajo este testigo desactiva una condición
        // necesaria, no existe segunda vuelta. Para el piso hay que probar
        // lo contrario: entrada y preservación en cada camino factible.
        if (feasible.some(Boolean) && feasible.every((possible, i) =>
            !possible || ranking.flags.some(flag => flag?.after[i] === false)
        )) {
            const one = Cost.constant(1);
            return { low: entersOnce ? one : zero, high: one, atLeastOne: entersOnce };
        }
        const dataHold = dataTruths.every((truth, index) => {
            const flag = ranking.flags[index];
            return flag == null ? truth === true :
                (flag.initial === true || truth === true) &&
                feasible.every((possible, i) => !possible || flag.after[i] === true);
        });
        // Un contador exacto da el número de vueltas de toda ejecución.
        const low =
            ranking.exact
                ? analysis.iterations
                : dataHold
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

function bindOracle(oracle, context) {
    return Object.freeze({
        id: oracle.id,
        label: oracle.label,
        lookup: oracle.lookup,
        evaluate: condition =>
            oracle.evaluate(condition, context)
    });
}

const LOOP_ITERATIONS = new WeakMap();
const AMORTIZED_WORK = new WeakMap();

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

        if (AMORTIZED_WORK.has(bounds)) {
            Object.defineProperty(node, "amortized", { value: AMORTIZED_WORK.get(bounds) });
        }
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
        ![S.LENGTH, "floor", "ceil"].includes(expression.name)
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

