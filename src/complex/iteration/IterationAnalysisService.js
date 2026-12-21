import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import {
    ComplexAnalysisError
} from "../../errors/ComplexAnalysisError.js";
import {
    CostExpressionFactory as Cost
} from "../algebra/CostExpressionFactory.js";
import { LoopIterationAnalyzer } from "./LoopIterationAnalyzer.js";
import { collectWrittenNames } from "./LoopControlVariables.js";
import { forLoopStep, isDescendingForLoop } from "../../ast/statements/ForNode.js";
import {
    createAbstractInterval,
    symbolicAbstractValue
} from "../abstract-domain/index.js";
import {
    IterationAnalysisModel
} from "./IterationAnalysisModel.js";
import {
    SymbolicValueResolver
} from "./SymbolicValueResolver.js";

/**
 * Recorre cada bloque en orden y captura el entorno simbólico disponible
 * justo antes de cada ciclo.
 */
export class IterationAnalysisService {

    constructor(options = {}) {
        this.loopAnalyzer =
            options.loopAnalyzer ??
            new LoopIterationAnalyzer();
        this.functionSummaryResolver =
            options.functionSummaryResolver ??
            null;
    }

    analyze(ast, options = {}) {
        if (
            ast?.type !==
            NodeTypes.PROGRAM
        ) {
            throw new ComplexAnalysisError(
                "Iteration analysis requires a Program AST.",
                ast?.location ?? null,
                {
                    code:
                        "CLRS_ITERATION_PROGRAM_REQUIRED"
                }
            );
        }

        this.activeFunctionSummaryResolver =
            options.functionSummaryResolver ??
            this.functionSummaryResolver;
        this.structuralLengths = options.structuralLengths;
        this.activeControlFlowAnalysis =
            options.controlFlowAnalysis ??
            null;
        const records = [];
        const resolver =
            this.createResolver();

        this.processStatements(
            ast.statements,
            resolver,
            records
        );

        return new IterationAnalysisModel(
            records
        );
    }

    createResolver(functionSummaryResolver) {
        return new SymbolicValueResolver(
            undefined,
            {
                structuralLengths: this.structuralLengths,
                functionSummaryResolver:
                    functionSummaryResolver ??
                    this.activeFunctionSummaryResolver ??
                    this.functionSummaryResolver
            }
        );
    }

    processStatements(
        statements,
        resolver,
        records
    ) {
        for (const statement of statements) {
            if (
                this.activeControlFlowAnalysis != null &&
                !this.activeControlFlowAnalysis
                    .isReachable(statement)
            ) {
                continue;
            }

            this.processStatement(
                statement,
                resolver,
                records
            );
        }
    }

    processStatement(
        statement,
        resolver,
        records
    ) {
        switch (statement.type) {
            case NodeTypes.ASSIGNMENT:
                this.processAssignment(
                    statement,
                    resolver
                );
                break;
            case NodeTypes.READ_STATEMENT:
                this.processRead(
                    statement,
                    resolver
                );
                break;
            case NodeTypes.FUNCTION_DECLARATION:
                this.processFunction(
                    statement,
                    records
                );
                break;
            case NodeTypes.IF_STATEMENT:
                this.processIf(
                    statement,
                    resolver,
                    records
                );
                break;
            case NodeTypes.WHILE_STATEMENT:
                this.processWhile(
                    statement,
                    resolver,
                    records
                );
                break;
            case NodeTypes.FOR_STATEMENT:
                this.processFor(
                    statement,
                    resolver,
                    records
                );
                break;
            default:
                break;
        }
    }

    processAssignment(
        statement,
        resolver
    ) {
        if (
            statement.left?.type ===
            NodeTypes.IDENTIFIER
        ) {
            resolver.assign(
                statement.left.name,
                statement.right
            );
        }
    }

    processRead(statement, resolver) {
        for (
            const target
            of statement.identifiers ?? []
        ) {
            if (
                target.type ===
                NodeTypes.IDENTIFIER
            ) {
                resolver.define(
                    target.name,
                    Cost.symbol(
                        target.name
                    )
                );
            }
        }
    }

    processFunction(
        statement,
        records
    ) {
        const functionResolver =
            this.createResolver();
        const previousFunction = this.currentFunction ?? null;

        this.currentFunction = statement;

        for (
            const parameter
            of statement.parameters ?? []
        ) {
            const name =
                parameter.identifier?.name;

            if (name != null) {
                functionResolver.define(
                    name,
                    Cost.symbol(name)
                );
            }
        }

        try {
            this.processStatements(
                statement.body.statements,
                functionResolver,
                records
            );
        } finally {
            this.currentFunction = previousFunction;
        }
    }

    processIf(
        statement,
        resolver,
        records
    ) {
        const branches = [
            {
                condition: statement.condition,
                block: statement.thenBlock
            },
            ...(statement.elseIfBranches ?? [])
                .map(branch => ({
                    condition: branch.condition,
                    block: branch.block
                })),
            ...(statement.elseBlock == null
                ? []
                : [{
                    condition: null,
                    block: statement.elseBlock
                }])
        ];
        const branchResolvers = [];
        const previousConditions = [];

        for (const branch of branches) {
            const branchResolver =
                resolver.clone();

            for (const condition of previousConditions) {
                branchResolver.assume(
                    condition,
                    false
                );
            }

            if (branch.condition != null) {
                branchResolver.assume(
                    branch.condition,
                    true
                );
            }

            if (branchResolver.isReachable()) {
                this.processStatements(
                    branch.block.statements,
                    branchResolver,
                    records
                );
            }
            branchResolvers.push(
                branchResolver
            );

            if (branch.condition != null) {
                previousConditions.push(
                    branch.condition
                );
            }
        }

        if (statement.elseBlock == null) {
            const fallthrough = resolver.clone();

            for (const condition of previousConditions) {
                fallthrough.assume(
                    condition,
                    false
                );
            }

            branchResolvers.push(
                fallthrough
            );
        }

        resolver.merge(
            branchResolvers
        );
    }

    processWhile(
        statement,
        resolver,
        records
    ) {
        const analysisResolver =
            this.sharedResolverBefore(
                statement,
                resolver
            ) ?? resolver;
        const analysis =
            this.loopAnalyzer
                .analyzeWhile(
                    statement,
                    analysisResolver,
                    { functionNode: this.currentFunction ?? null }
                );

        records.push({
            node: statement,
            analysis,
            environment:
                analysisResolver.snapshot()
        });

        const writtenNames =
            collectWrittenNames(
                statement.body
            );
        const bodyResolver =
            resolver.clone();

        bodyResolver.assume(
            statement.condition,
            true
        );

        this.forgetNames(
            bodyResolver,
            writtenNames
        );

        this.processStatements(
            statement.body.statements,
            bodyResolver,
            records
        );

        this.forgetNames(
            resolver,
            writtenNames
        );
        this.applyLoopPostState(
            resolver,
            analysis
        );
    }

    processFor(
        statement,
        resolver,
        records
    ) {
        const analysisResolver =
            this.sharedResolverBefore(
                statement,
                resolver
            ) ?? resolver;
        const analysis =
            this.loopAnalyzer
                .analyzeFor(
                    statement,
                    analysisResolver
                );

        records.push({
            node: statement,
            analysis,
            environment:
                analysisResolver.snapshot()
        });

        const bodyResolver =
            resolver.clone();
        const variable =
            statement.initializer
                ?.left?.name;
        const writtenNames =
            collectWrittenNames(
                statement.body
            );

        this.forgetNames(
            bodyResolver,
            writtenNames
        );

        if (variable != null) {
            bodyResolver.define(
                variable,
                Cost.symbol(variable),
                {
                    abstractValue:
                        symbolicAbstractValue(
                            variable,
                            {
                                interval:
                                    forVariableInterval(
                                        statement,
                                        resolver
                                    )
                            }
                        )
                }
            );
        }

        bodyResolver.assume(
            statement.condition,
            true
        );

        this.processStatements(
            statement.body.statements,
            bodyResolver,
            records
        );

        if (variable != null) {
            writtenNames.add(variable);
        }

        this.forgetNames(
            resolver,
            writtenNames
        );
        this.applyLoopPostState(
            resolver,
            analysis
        );
    }

    forgetNames(resolver, names) {
        for (const name of names) {
            resolver.forget(name);
        }
    }

    applyLoopPostState(resolver, analysis) {
        // Valores de salida acotados de un ciclo con función de rango.
        for (const [variable, value] of analysis?.ranking?.exitValues ?? []) {
            resolver.define(
                variable,
                value,
                {
                    dependencies: [variable],
                    source: "loop-postcondition",
                    exact: false
                }
            );
        }

        const trajectory =
            analysis?.trajectory;

        if (
            trajectory?.variable == null ||
            trajectory.postValue == null ||
            analysis.kind === "unknown"
        ) {
            return;
        }

        resolver.define(
            trajectory.variable,
            trajectory.postValue,
            {
                dependencies:
                    [trajectory.variable],
                source:
                    "loop-postcondition",
                exact: false
            }
        );
    }

    sharedResolverBefore(
        node,
        sequentialResolver = null
    ) {
        const shared =
            this.activeControlFlowAnalysis
            ?.createResolverAtLoopEntry(
                node,
                {
                    functionSummaryResolver:
                        this
                            .activeFunctionSummaryResolver
                }
            ) ?? null;

        if (
            shared == null ||
            sequentialResolver == null
        ) {
            return shared;
        }

        const combined = shared.clone();
        combined.structuralLengths = this.structuralLengths;
        const snapshot =
            sequentialResolver.snapshot();

        for (const binding of snapshot.bindings) {
            // El estado compartido puede perder definiciones que el recorrido
            // secuencial conserva (por ejemplo, n1 = q - p + 1 después de dos
            // ciclos, o k = n justo antes de un ciclo interno). Se recuperan
            // las que el estado compartido no conoce; para las variables que
            // el ciclo escribe, el valor secuencial es su valor de entrada.
            const shared =
                combined.getAbstract(binding.name);
            const recovered =
                binding.source !==
                    "loop-postcondition" &&
                isUnresolved(
                    shared?.expression,
                    binding.name
                ) &&
                (
                    !isUnresolved(binding.expression, binding.name) ||
                    (
                        hasFiniteBound(binding.abstractValue) &&
                        !hasFiniteBound(shared)
                    )
                );

            if (
                binding.source !==
                    "loop-postcondition" &&
                !recovered
            ) {
                continue;
            }

            combined.define(
                binding.name,
                binding.expression,
                {
                    dependencies:
                        binding.dependencies,
                    source: binding.source,
                    exact: false,
                    abstractValue:
                        binding.abstractValue
                }
            );
        }

        return combined;
    }
}

function isUnresolved(expression, name) {
    return expression == null ||
        expression.kind === "unknown" ||
        (expression.kind === "symbol" && expression.name === name);
}

/**
 * Dentro de un `para` con inicio constante, la variable nunca cruza su valor
 * inicial: no baja de él si avanza y no sube de él si retrocede.
 */
function forVariableInterval(statement, resolver) {
    const start = resolver.resolveAbstract(
        statement.initializer?.right
    )?.expression;
    const step = statement.increment?.right;

    if (start?.kind !== "constant") {
        return undefined;
    }

    // Con un paso explícito, el lenguaje garantiza que es mayor que cero en
    // cada vuelta: la dirección la fija hasta o bajahasta.
    if (forLoopStep(statement) != null) {
        return isDescendingForLoop(statement)
            ? createAbstractInterval(-Infinity, start.value)
            : createAbstractInterval(start.value, Infinity);
    }

    if (
        step?.type !== NodeTypes.BINARY_EXPRESSION ||
        step.right?.type !== NodeTypes.NUMBER_LITERAL
    ) {
        return undefined;
    }

    const amount = Number(step.right.value) *
        (step.operator === "-" ? -1 : step.operator === "+" ? 1 : 0);

    if (amount > 0) {
        return createAbstractInterval(start.value, Infinity);
    }

    if (amount < 0) {
        return createAbstractInterval(-Infinity, start.value);
    }

    return undefined;
}

function hasFiniteBound(abstractValue) {
    return Number.isFinite(abstractValue?.interval?.lower) ||
        Number.isFinite(abstractValue?.interval?.upper);
}
