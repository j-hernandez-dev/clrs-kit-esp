import { NodeTypes } from "../ast/core/NodeTypes.js";
import { ASTVisitor } from "../ast/visitors/ASTVisitor.js";
import { ComplexAnalysisError } from "../errors/ComplexAnalysisError.js";
import { sharingExpressions } from "./algebra/CostExpression.js";
import { CostExpressionFactory as Cost } from "./algebra/CostExpressionFactory.js";
import { simplifyCostExpression } from "./algebra/CostExpressionSimplifier.js";
import { costNameOf } from "./algebra/CostName.js";
import { COST_UNIT } from "./algebra/CostUnit.js";
import { isAddedFunction } from "./algebra/InternalNameMark.js";
import { AsymptoticAnalysisService } from "./asymptotic/AsymptoticAnalysisService.js";
import { BlockCostNode } from "./BlockCostNode.js";
import { analyzeReferences } from "./control-flow/ReferenceAnalysis.js";
import { conditionalCost } from "./cost-tree/ConditionalCost.js";
import { attach, attachExecutionBounds } from "./cost-tree/CostNodeMetadata.js";
import { functionCost } from "./cost-tree/FunctionCost.js";
import { followErrors } from "./errors/ErrorFlow.js";
import { loopCost } from "./cost-tree/LoopCost.js";
import { callTerms, expressionCost, NO_COST } from "./CostCallExpressions.js";
import { CostNode } from "./CostNode.js";
import { FunctionSemanticSummaryService } from "./function-semantics/index.js";
import { shapeContracts } from "./function-semantics/ResultShape.js";
import { arrayEffects, lengthPreservingFunctions } from "./function-semantics/SizeEffects.js";
import { isolateFunctionNames } from "./FunctionNameIsolation.js";
import { analyzeGuiCosts } from "./gui/GuiCostAnalysis.js";
import { IterationAnalysisKind } from "./iteration/IterationAnalysis.js";
import { IterationAnalysisService } from "./iteration/IterationAnalysisService.js";
import { createUnknownIteration } from "./iteration/IterationResults.js";
import { MeasureStability } from "./iteration/MeasureStability.js";
import { structuralMeasures } from "./iteration/StructuralMeasures.js";
import { SymbolicValueResolver } from "./iteration/SymbolicValueResolver.js";
import { isEntryCopy, separateEntryValues } from "./ParameterEntryValues.js";
import { measuredParameters } from "./recurrence/LevelToll.js";
import { RecurrenceInputAnalysisService } from "./recurrence/RecurrenceInputAnalysisService.js";
import { explainLoop } from "./memory/MemoryExplanations.js";
import { MemoryName } from "./memory/MemoryNames.js";
import { describeMemory } from "./memory/MemoryProgram.js";
import { followAttempts } from "./received/AttemptedCalls.js";
import { followReceivedFunctions } from "./received/ReceivedFunctions.js";
import { ReportNode } from "./ReportNode.js";
import {
    bindOracle,
    createExecutionBounds,
    ExecutionExit,
    leafExecutionBounds,
    sequenceExecutionBounds
} from "./scenario/ExecutionBounds.js";
import { FactContext } from "./scenario/FactContext.js";
import { createFactEnvironment } from "./scenario/FactTransfer.js";
import { createScenarioCost, createUniformScenarioCost, ScenarioCostConfidence, ScenarioCostModel, sumScenarioCosts } from "./scenario/index.js";
import { createInputWitnessOracles } from "./scenario/InputWitness.js";
import { combineConfidence, isZeroCost } from "./scenario/ScenarioCost.js";
import { ComplexityControlFlowAnalysisService } from "./soundness/index.js";
import { UnknownComplexityAnalysisService } from "./unknown/index.js";
import { analyzeFunctionInputs, functionInputs, READ_ONLY_CALL_NAMES } from "./scenario/FunctionInputs.js";

/**
 * Recorre el programa y construye su árbol de costo.
 *
 * Prepara lo que se sabe del programa entero (flujo, efectos, vueltas de cada
 * ciclo, medidas de cada recursión) y avanza por las instrucciones con los hechos
 * que valen en cada punto (`factContext`, y `oracleFacts` para los testigos que
 * ya tomaron una rama). Las instrucciones compuestas y las funciones están en
 * `cost-tree/`.
 */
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
        /** Funciones que no modifican los arreglos que reciben. */
        this.readOnlyCalls = new Set(READ_ONLY_CALL_NAMES);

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

        return sharingExpressions(() => this.analyzeProgram(ast, semanticModel));
    }

    analyzeProgram(ast, semanticModel) {
        ast = followAttempts(ast, semanticModel);
        ast = describeMemory(ast, semanticModel);
        // Una función del usuario con nombre de biblioteca gana en CLRS: el
        // motor la analiza con su cuerpo y nunca con la regla incorporada.
        ast = isolateFunctionNames(ast, semanticModel);
        // Cada función que se recibe, o que se declara dentro de otra, es una
        // más a la que se llama por su nombre.
        ast = followReceivedFunctions(ast);
        // Un error sale de la función, y de quien la llamó, hasta que se atrapa.
        ast = followErrors(ast, program => this.flowOf(program));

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
        this.lostWork = [];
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
        const shapes = shapeContracts(ast, this.readOnlyCalls, this.functionSemanticSummaryAnalysis);
        this.readOnlyFunctions = shapes.readOnly;
        this.structuralMeasures = structuralMeasures(ast, shapes.readOnly, shapes.shapes);
        // Lo que vale un argumento justo antes de la llamada, en función de la entrada.
        this.valueOf = (argument, call) => simplifyCostExpression(
            (this.controlFlowAnalysis?.createResolverBefore(call) ?? this.callArgumentResolver).resolve(argument)
        );
        /** @type {import("./memory/MemoryExplanations.js").DefinitionsOf} */
        this.definitionsOf = (name, node) => {
            const state = this.controlFlowAnalysis?.getLoopEntryState(node) ?? this.controlFlowAnalysis?.getStateBefore(node);

            return (state?.get(name)?.definitions ?? []).filter(({ type }) => type === NodeTypes.ASSIGNMENT);
        };
        this.measures = new MeasureStability(this.functions, this.references, [], new Map(), this.structuralMeasures, this.valueOf);
        this.arrayEffects = arrayEffects(ast, this.references);
        this.returnRanges = new Map((this.functionSemanticSummaryAnalysis?.all?.() ?? [])
            .filter(summary => summary.returnRange)
            .map(summary => [summary.name, { parameters: summary.parameters, range: summary.returnRange }]));
        this.factEnvironment = createFactEnvironment({
            references: this.references,
            arrayEffects: this.arrayEffects,
            returnRanges: this.returnRanges,
            readOnlyCalls: this.readOnlyCalls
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
            measuredParameters(this.recurrenceInputAnalysis.getFunction(costNameOf(name))?.measure),
        this.references);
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

        attach(report, "references", this.references);
        attachScenarioCostModel(
            report,
            nodes
        );
        if (this.guiCostAnalysis.calls.length) {
            attach(report, "guiCostModel", this.guiCostAnalysis);
        }
        attach(report, "functionSemanticSummaryAnalysis", this.functionSemanticSummaryAnalysis);

        this.asymptoticAnalyzer
            .analyze(report);
        this.unknownComplexityAnalyzer
            .analyze(report);

        // Las que añade el análisis no son del programa: sólo las muestra quien las llama.
        const [added, own] = [true, false].map(isAdded => nodes.filter(node =>
            isAddedFunction(node.functionName ?? "") === isAdded
        ));

        attach(report, "addedFunctions", added);
        report.statementsCost = own;

        return report;
    }

    /** Si una condición se cumple al llegar a una instrucción de un programa, por su flujo. */
    flowOf(program) {
        const flow = this.controlFlowAnalyzer.analyze(program, {
            functionSummaryResolver: this.functionSemanticSummaryAnalyzer.analyze(program)
        });

        const environment = createFactEnvironment({ readOnlyCalls: this.readOnlyCalls });
        const contexts = new Map();

        for (const { type, body } of program.statements) {
            if (type === NodeTypes.FUNCTION_DECLARATION) {
                environment.visitSites(body.statements, environment.empty(), (statement, context) => contexts.set(statement, context));
            }
        }

        return (node, condition) => flow.isReachable(node)
            ? flow.createResolverBefore(node)?.flowTruth(condition) ?? contexts.get(node)?.comparison(condition) ?? null : false;
    }

    /** Valor conocido de una condición, por el flujo del programa. */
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
            callArgumentResolver: this.callArgumentResolver, definitionsOf: this.definitionsOf
        });

        for (const { node, expression } of terms) {
            this.callCosts.set(node, expression);
        }

        return terms;
    }

    buildInstructionExpression(statement, context = this.factContext, base = COST_UNIT) {
        const terms = this.getFunctionCalls(statement);

        return expressionCost(base, terms, this.oraclesIn(context, this.oracleFacts));
    }

    expressionScenario(cost, assumptions = []) {
        return cost.low === cost.high
            ? createUniformScenarioCost(cost.high, { assumptions })
            : createScenarioCost({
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

    assignment(statement) {
        return this.instructionNode(statement, statement);
    }

    writeStatement(statement) {
        return this.instructionNode(statement, [statement.expressions ?? [], statement.released]);
    }

    readStatement(statement) {
        return this.instructionNode(statement, [statement.identifiers, statement.released]);
    }

    returnStatement(statement) {
        if (statement.isFree) {
            return attachImplicit(this.costNode(statement, NO_COST));
        }
        // Un error cuesta lo que cuesta llamar a lo que lo produce.
        if (statement.isAbrupt) {
            return this.costNode(statement, this.buildInstructionExpression(statement.expression, this.factContext, null));
        }

        return this.instructionNode(statement, [statement.expression, statement.released]);
    }

    functionCall(statement) {
        const node = this.costNode(
            statement,
            this.buildInstructionExpression(statement, this.factContext, null)
        );

        // Lo que se libera al terminar un bloque de código no está escrito en ninguna línea.
        if (statement.identifier.name === MemoryName.RELEASE) {
            attach(node, "implicit", true);
        }

        return node;
    }

    functionsDeclaration(statement) {
        return functionCost(this, statement);
    }

    ifStatement(statement) {
        return conditionalCost(this, statement);
    }

    whileStatement(statement) {
        return loopCost(this, statement);
    }

    forStatement(statement) {
        return loopCost(this, statement);
    }

    /** Análisis de un ciclo ya recorrido, con lo que su cuerpo dejó demostrado. */
    finishLoop(statement, analysis) {
        const stable = this.measures.finish(analysis);
        const counted = this.stateSpaces.get(statement)?.analysis ?? stable;
        const reason = counted?.kind === IterationAnalysisKind.UNKNOWN ? explainLoop(statement, this.definitionsOf) : null;
        const corrected = reason === null ? counted : createUnknownIteration(statement, reason.code, reason.message, counted.variable);

        if (corrected !== analysis) {
            this.iterationCorrections.set(statement, corrected);
        }

        return corrected;
    }

    buildInstructions(statements = []) {
        return statements
            .filter(statement => this.controlFlowAnalysis
                ?.isReachable(statement.normalizedFrom ?? statement) ?? true)
            .map(statement => {
                if (statement.type === NodeTypes.FUNCTION_DECLARATION) {
                    return this.visit(statement);
                }

                this.measures.record(statement, this.factEnvironment, this.factContext);

                // Lo que añade el propio análisis no es trabajo del programa.
                const node = isEntryCopy(statement) || statement.isImplicit ? null : this.visit(statement);

                this.advanceFacts(statement);

                return node;
            })
            .filter(Boolean);
    }

    /**
     * Actualiza los hechos después de ejecutar una instrucción simple. Las
     * instrucciones compuestas (`si`, ciclos) ya dejaron su propio contexto
     * de salida.
     */
    advanceFacts(statement) {
        if (!statement?.isImplicit && [NodeTypes.IF_STATEMENT, NodeTypes.WHILE_STATEMENT, NodeTypes.FOR_STATEMENT].includes(statement?.type)) {
            return;
        }

        this.factContext = this.factEnvironment.step(statement, this.factContext);

        for (const [id, context] of this.oracleFacts) {
            this.oracleFacts.set(id, this.factEnvironment.step(statement, context));
        }
    }

    /**
     * Oráculos que evalúan las condiciones con un contexto de hechos fijo.
     */
    oraclesIn(context, overrides = new Map()) {
        return this.oracles.map(oracle =>
            bindOracle(oracle, overrides.get(oracle.id) ?? context)
        );
    }

    /** Instrucciones de un bloque, con su costo conjunto. */
    buildBlock(statements = []) {
        const instructions = this.buildInstructions(statements);

        return {
            instructions,
            scenarioCost: sumScenarioCosts(instructions.map(node => node.scenarioCost)),
            executionBounds: this.sequenceBounds(null, instructions)
        };
    }

    /** Nodo de una rama: las condiciones que se evalúan para entrar y su bloque. */
    buildBlockNode(type, location, prefix, statements) {
        const instructions = this.buildInstructions(statements);
        const condition = this.expressionScenario(prefix);
        const body = sumScenarioCosts(instructions.map(node => node.scenarioCost));
        const total = side => isZeroCost(condition[side]) ? body[side] : Cost.sum([condition[side], Cost.group(body[side])]);
        const confidence = side => combineConfidence([condition.confidence[side], body.confidence[side]]);
        const cost = createScenarioCost({
            best: total("best"),
            worst: total("worst"),
            assumptions: [...condition.assumptions, ...body.assumptions],
            evidence: [...condition.evidence, ...body.evidence],
            confidence: { best: confidence("best"), worst: confidence("worst") }
        });
        const node = new BlockCostNode(type, location, cost.worst, instructions, cost);

        attach(node, "conditionPrefix", prefix);
        attachExecutionBounds(node, this.sequenceBounds(prefix, instructions));

        return node;
    }

    instructionNode(statement, evaluated) {
        return this.costNode(statement, this.buildInstructionExpression(evaluated));
    }

    costNode({ type, location }, cost) {
        const node = new CostNode(
            type,
            location,
            cost.high,
            this.expressionScenario(cost, this.guiCostAnalysis?.assumptions)
        );

        attachExecutionBounds(node, this.leafBounds(
            cost,
            type === NodeTypes.RETURN_STATEMENT ? ExecutionExit.ALWAYS : ExecutionExit.NEVER
        ));

        return node;
    }

    leafBounds(cost, exit = ExecutionExit.NEVER) {
        return createExecutionBounds(this.oracles, oracle => ({ ...cost.at(oracle), exit }));
    }

    boundsOf(node) {
        const cost = node.costExpression ?? COST_UNIT;

        return node.executionBounds ?? leafExecutionBounds(this.oracles, { low: cost, high: cost });
    }

    sequenceBounds(prefix, nodes) {
        const items = nodes.map(node => this.boundsOf(node));

        if (prefix != null) {
            items.unshift(this.leafBounds(prefix));
        }

        return sequenceExecutionBounds(this.oracles, null, items);
    }
}

/** Lo que añade el análisis no está escrito en ninguna línea. */
function attachImplicit(node) {
    attach(node, "implicit", true);

    return node;
}

function attachScenarioCostModel(report, roots) {
    const records = [];
    const collect = node => {
        records.push({ node, cost: node.scenarioCost });
        (node.instructions ?? []).forEach(collect);
    };

    roots.forEach(collect);
    attach(report, "scenarioCostAnalysis", new ScenarioCostModel(records));
}
