import { NodeTypes } from "../../ast/core/NodeTypes.js";
import { ComplexAnalysisError } from "../../errors/ComplexAnalysisError.js";
import { costNameOf } from "../algebra/CostName.js";
import { PointMoment, programPoint } from "../algebra/InternalNameMark.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import { SymbolicValueResolver } from "../iteration/SymbolicValueResolver.js";
import { assignedVariables } from "../scenario/WrittenVariables.js";
import { indexGrowthSoundness, inferIndexGrowthMeasure } from "./IndexGrowthMeasure.js";
import { jointMeasure } from "./JointRecurrenceMeasure.js";
import { RecurrenceInputAnalysisModel } from "./RecurrenceInputAnalysisModel.js";
import { relationForRecord, validMeasures } from "./RecurrenceMeasures.js";
import { analyzeRecurrenceScenarios } from "./RecurrenceScenarioAnalysis.js";

export class RecurrenceInputAnalysisService {

    constructor(options = {}) {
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
                "Recurrence input analysis requires a Program AST.",
                ast?.location ?? null,
                {
                    code:
                        "CLRS_RECURRENCE_PROGRAM_REQUIRED"
                }
            );
        }

        const definitions = [];
        const allCalls = [];
        this.activeControlFlowAnalysis =
            options.controlFlowAnalysis ??
            null;
        this.activeArrayEffects =
            options.arrayEffects ??
            null;
        this.activeLengthPreservingCalls =
            options.lengthPreservingCalls ??
            null;

        for (
            const statement
            of ast.statements
        ) {
            if (
                statement.type !==
                NodeTypes.FUNCTION_DECLARATION
            ) {
                continue;
            }

            const definition =
                this.analyzeFunction(
                    statement,
                    options.functionSummaryResolver
                );

            definitions.push(
                definition
            );
            allCalls.push(
                ...definition.calls
            );
        }

        return new RecurrenceInputAnalysisModel({
            functions: definitions,
            calls: allCalls
        });
    }

    analyzeFunction(
        statement,
        functionSummaryResolver = null
    ) {
        const name =
            statement.identifier.name;
        const parameters =
            (statement.parameters ?? [])
                .map(parameter =>
                    parameter.identifier
                        ?.name
                )
                .filter(Boolean);
        const resolver =
            this.createResolver(
                functionSummaryResolver
            );
        const records = [];

        for (const parameter of parameters) {
            resolver.define(parameter);
        }

        this.processStatements(
            statement.body.statements,
            resolver,
            records,
            name
        );

        const recursiveCalls =
            records.filter(
                record =>
                    record.callee === name
            );
        const arrays = arrayParameterNames(statement);
        const flow =
            this.activeControlFlowAnalysis
                ?.getFunction(statement) ??
            null;
        const { measure, soundness } =
            this.chooseMeasure({
                name,
                statement,
                parameters,
                arrays,
                recursiveCalls,
                flow
            });
        const calls =
            records.map(record => {
                const relation =
                    record.callee === name &&
                    measure != null
                        ? relationForRecord(
                            measure,
                            parameters,
                            record
                        )
                        : null;

                return Object.freeze({
                    ...record,
                    costName:
                        costNameOf(record.callee),
                    recursive:
                        record.callee ===
                        name,
                    relation
                });
            });

        return Object.freeze({
            name,
            costName: costNameOf(name),
            parameters:
                Object.freeze([
                    ...parameters
                ]),
            measure,
            soundness,
            flow,
            calls:
                Object.freeze(calls)
        });
    }

    /**
     * Medida de la recursión: la primera candidata (parámetro, intervalo,
     * longitud menos índice) con la que se demuestra la terminación; si
     * ninguna, un índice que crece geométricamente hasta una cota. Si nada
     * se demuestra, queda la elección clásica (parámetro o intervalo en el
     * orden de los parámetros) con su diagnóstico: las medidas nuevas sólo
     * se adoptan cuando demuestran algo.
     */
    chooseMeasure({ name, statement, parameters, arrays, recursiveCalls, flow }) {
        const scenarios = measure =>
            analyzeRecurrenceScenarios({
                name,
                measure,
                flow,
                transitions:
                    recursiveCalls.flatMap(record =>
                        measure == null
                            ? null
                            : relationForRecord(
                                measure,
                                parameters,
                                record,
                                { expandDecrements: true }
                            )
                    )
            });
        const joint = recursiveCalls.length > 0 && jointMeasure({ name, parameters, arrays, flow });
        if (joint) return { measure: joint, soundness: scenarios(joint) };

        const stableArrays = this.stableArrays(statement);
        const candidates =
            validMeasures(
                parameters,
                recursiveCalls,
                {
                    arrays,
                    stableArrays
                }
            );

        for (const candidate of candidates) {
            const soundness = scenarios(candidate);

            if (soundness.terminationProven) {
                return { measure: candidate, soundness };
            }
        }

        const growth =
            recursiveCalls.length === 0
                ? null
                : inferIndexGrowthMeasure({
                    statement,
                    parameters,
                    scalars: parameters.filter(parameter =>
                        !arrays.includes(parameter)
                    ),
                    stableArrays,
                    flow,
                    recursiveNames: new Set([name])
                });

        if (growth != null) {
            const soundness = indexGrowthSoundness({
                name,
                measure: growth,
                flow,
                recursiveNames: new Set([name])
            });

            if (soundness.terminationProven) {
                return { measure: growth, soundness };
            }
        }

        const classic =
            candidates.find(candidate =>
                candidate.kind === "parameter" ||
                (candidate.kind === "interval" && candidate.reversed !== true)
            ) ?? null;

        return { measure: classic, soundness: scenarios(classic) };
    }

    /**
     * Arreglos parámetro cuya longitud no cambia durante la función: no se
     * reasignan, sólo pasan a funciones que conservan longitudes y toda
     * escritura de sus elementos queda dentro del arreglo sin obligaciones
     * para quien llama. Sólo con ellos `Longitud(A)` puede ser parte de una
     * medida de recursión.
     */
    stableArrays(statement) {
        const name = statement.identifier?.name;
        const effect = this.activeArrayEffects?.get(name) ?? null;

        if (
            effect == null ||
            this.activeLengthPreservingCalls?.has(name) !== true
        ) {
            return [];
        }

        return (statement.parameters ?? [])
            .filter(parameter =>
                (parameter.dimensions?.length ?? 0) > 0
            )
            .map(parameter => parameter.identifier?.name)
            .filter(array => {
                const writes = effect.arrays.get(array);

                return array != null && (
                    writes == null ||
                    (writes.grows === false && writes.bounds.length === 0)
                );
            });
    }

    createResolver(functionSummaryResolver = null) {
        return new SymbolicValueResolver(
            undefined,
            {
                functionSummaryResolver:
                    functionSummaryResolver ??
                    this.functionSummaryResolver
            }
        );
    }

    processStatements(
        statements,
        resolver,
        records,
        functionName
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
                records,
                functionName
            );
        }
    }

    processStatement(
        statement,
        resolver,
        records,
        functionName
    ) {
        switch (statement.type) {
            case NodeTypes.ASSIGNMENT:
                this.collectCalls(
                    statement,
                    resolver,
                    records,
                    functionName
                );

                if (
                    statement.left?.type ===
                    NodeTypes.IDENTIFIER
                ) {
                    resolver.assign(
                        statement.left.name,
                        statement.right
                    );
                }
                break;
            case NodeTypes.READ_STATEMENT:
                this.collectCalls(statement.identifiers, resolver, records, functionName);
                for (
                    const target
                    of statement.identifiers ?? []
                ) {
                    if (
                        target.type ===
                        NodeTypes.IDENTIFIER
                    ) {
                        resolver.defineUnknown(
                            target.name,
                            programPoint(target)
                        );
                    }
                }
                break;
            case NodeTypes.WRITE_STATEMENT:
                this.collectCalls(
                    statement.expressions,
                    resolver,
                    records,
                    functionName
                );
                break;
            case NodeTypes.RETURN_STATEMENT:
                this.collectCalls(
                    statement.expression,
                    resolver,
                    records,
                    functionName
                );
                break;
            case NodeTypes.FUNCTION_CALL:
                this.collectCalls(
                    statement,
                    resolver,
                    records,
                    functionName
                );
                break;
            case NodeTypes.IF_STATEMENT:
                this.processIf(
                    statement,
                    resolver,
                    records,
                    functionName
                );
                break;
            case NodeTypes.WHILE_STATEMENT:
                this.processWhile(
                    statement,
                    resolver,
                    records,
                    functionName
                );
                break;
            case NodeTypes.FOR_STATEMENT:
                this.processFor(
                    statement,
                    resolver,
                    records,
                    functionName
                );
                break;
            default:
                this.collectCalls(
                    statement,
                    resolver,
                    records,
                    functionName
                );
        }
    }

    processIf(
        statement,
        resolver,
        records,
        functionName
    ) {
        this.collectCalls(
            statement.condition,
            resolver,
            records,
            functionName
        );

        for (
            const branch
            of statement.elseIfBranches ?? []
        ) {
            this.collectCalls(
                branch.condition,
                resolver,
                records,
                functionName
            );
        }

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
        const previousConditions = [];
        const outcomes = [];

        for (const branch of branches) {
            const branchResolver = resolver.clone();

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
                    records,
                    functionName
                );
            }

            outcomes.push(branchResolver);

            if (branch.condition != null) {
                previousConditions.push(
                    branch.condition
                );
            }
        }

        // Sin `sino`, también se sigue de largo con todas las condiciones
        // falsas.
        if (statement.elseBlock == null) {
            const fallthrough = resolver.clone();

            for (const condition of previousConditions) {
                fallthrough.assume(condition, false);
            }

            outcomes.push(fallthrough);
        }

        // Lo que sigue al `si` ve la unión de las ramas: una variable
        // asignada en una rama (`m = l`) ya no tiene su valor anterior.
        resolver.merge(outcomes, programPoint(statement));
    }

    processWhile(
        statement,
        resolver,
        records,
        functionName
    ) {
        this.collectCalls(
            statement.condition,
            resolver,
            records,
            functionName
        );
        this.processStatements(
            statement.body.statements,
            resolver.clone()
                .assume(
                    statement.condition,
                    true
                ),
            records,
            functionName
        );
        forgetAssigned(resolver, statement.body);
    }

    processFor(
        statement,
        resolver,
        records,
        functionName
    ) {
        const loopResolver =
            resolver.clone();

        this.collectCalls(
            statement.initializer,
            loopResolver,
            records,
            functionName
        );

        if (
            statement.initializer
                ?.left?.type ===
            NodeTypes.IDENTIFIER
        ) {
            loopResolver.assign(
                statement.initializer
                    .left.name,
                statement.initializer
                    .right
            );
        }

        this.collectCalls(
            [
                statement.condition,
                statement.increment
            ],
            loopResolver,
            records,
            functionName
        );
        loopResolver.assume(
            statement.condition,
            true
        );
        this.processStatements(
            statement.body.statements,
            loopResolver,
            records,
            functionName
        );
        forgetAssigned(resolver, statement);
    }

    collectCalls(source, resolver, records, functionName) {
        for (const { node: value } of evaluatedCalls(source)) {
            if (this.activeControlFlowAnalysis?.isReachable(value) === false) continue;
            const shared =
                this.activeControlFlowAnalysis
                    ?.getCallSite(value) ??
                null;
            const argumentsList =
                shared?.arguments ??
                (value.arguments ?? [])
                    .map(argument =>
                        resolver.resolve(
                            argument
                        )
                    );
            const alternatives =
                shared
                    ?.argumentAlternatives ??
                argumentsList.map(
                    argument => [argument]
                );

            records.push({
                node: value,
                caller: functionName,
                callee:
                    value.identifier.name,
                arguments:
                    Object.freeze([
                        ...argumentsList
                    ]),
                argumentAlternatives:
                    Object.freeze(
                        alternatives.map(
                            values =>
                                Object.freeze([
                                    ...values
                                ])
                        )
                    ),
                relationalContext:
                    shared?.context ?? null,
                ssaState:
                    shared?.ssaState ?? null
            });
        }
    }
}

/**
 * Después de un ciclo, las variables que su cuerpo asigna pueden tener
 * cualquier valor de sus vueltas.
 */
function forgetAssigned(resolver, node) {
    for (const name of assignedVariables(node)) {
        resolver.defineUnknown(name, programPoint(node, PointMoment.EXIT));
    }
}

function arrayParameterNames(statement) {
    return (statement.parameters ?? [])
        .filter(parameter =>
            (parameter.dimensions?.length ?? 0) > 0
        )
        .map(parameter => parameter.identifier?.name)
        .filter(Boolean);
}
