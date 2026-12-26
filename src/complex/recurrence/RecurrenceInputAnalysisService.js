import { jointMeasure } from "./JointRecurrenceMeasure.js";
import { evaluatedCalls } from "../ir/ExpressionEvaluation.js";
import {
    NodeTypes
} from "../../ast/core/NodeTypes.js";
import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { EXIT_VALUE_CALL } from "../asymptotic/ExitValueElimination.js";
import { isEuclideanCall } from "./EuclideanReduction.js";
import {
    ComplexAnalysisError
} from "../../errors/ComplexAnalysisError.js";
import {
    SymbolicValueResolver
} from "../iteration/SymbolicValueResolver.js";
import {
    compareAffineReduction,
    createAffine,
    lengthSymbol,
    substituteAffine
} from "./AffineExpression.js";
import {
    generalizedReductionForCall
} from "./GeneralizedReduction.js";
import {
    RecurrenceInputAnalysisModel
} from "./RecurrenceInputAnalysisModel.js";
import {
    CostExpressionKind
} from "../algebra/CostExpression.js";
import {
    StandardLibrarySymbolicEffect,
    getStandardLibraryDefinition
} from "../../standard-library/StandardLibraryCatalog.js";
import {
    analyzeRecurrenceScenarios
} from "./RecurrenceScenarioAnalysis.js";
import { assignedVariables } from "../scenario/FactContext.js";
import { PointMoment, programPoint } from "../algebra/InternalNameMark.js";
import {
    indexGrowthRelation,
    indexGrowthSoundness,
    inferIndexGrowthMeasure
} from "./IndexGrowthMeasure.js";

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
                        "T" +
                        record.callee,
                    recursive:
                        record.callee ===
                        name,
                    relation
                });
            });

        return Object.freeze({
            name,
            costName: "T" + name,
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

function validMeasures(
    parameters,
    recursiveCalls,
    { arrays = [], stableArrays = [] } = {}
) {
    if (
        parameters.length === 0 ||
        recursiveCalls.length === 0
    ) {
        return [];
    }

    // Un arreglo no es un número: sólo su longitud puede ser parte de una
    // medida.
    const scalars = parameters.filter(parameter =>
        !arrays.includes(parameter)
    );
    const candidates = [
        ...scalars.map(
            parameter =>
                parameterMeasure(
                    parameter
                )
        ),
        ...intervalMeasures(
            scalars
        ),
        ...lengthMeasures(
            scalars,
            stableArrays
        )
    ];
    const valid =
        candidates.filter(candidate =>
            recursiveCalls.every(call =>
                relationForRecord(
                    candidate,
                    parameters,
                    call
                ) != null
            )
        );

    valid.sort(
        compareMeasures
    );

    return valid;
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

function relationForRecord(
    measure,
    parameters,
    record,
    { expandDecrements = false } = {}
) {
    if (measure?.kind === "joint") {
        return Object.freeze({ kind: "joint", aggregation: measure.aggregation });
    }

    // Crecimiento geométrico del índice: demostrado camino por camino.
    if (measure?.kind === "growth") {
        return indexGrowthRelation(measure);
    }

    // MCD(b, a % b): el divisor decrece estrictamente hasta 0 (Lamé).
    if (
        measure?.kind === "parameter" &&
        isEuclideanCall(record.node, parameters, measure.parameter)
    ) {
        return Object.freeze({ kind: "euclid" });
    }

    const variants =
        expandArgumentAlternatives(
            record.arguments,
            record.argumentAlternatives
        );
    const relations = variants.map(
        argumentsList =>
            relationForCall(
                measure,
                parameters,
                argumentsList
            )
    );

    if (relations.some(relation =>
        relation == null
    )) {
        return null;
    }

    // La prueba de frontera debe cubrir cada salto de la unión SSA.
    // El contrato público de progreso sigue usando sólo el mínimo.
    if (expandDecrements && relations.every(relation => relation.kind === "decrement")) {
        return relations;
    }
    return combineRelations(relations);
}

function expandArgumentAlternatives(
    argumentsList,
    alternatives
) {
    if (
        !Array.isArray(alternatives) ||
        alternatives.length !==
            argumentsList.length
    ) {
        return [argumentsList];
    }

    let variants = [[]];

    for (const values of alternatives) {
        variants = variants.flatMap(prefix =>
            values.map(value => [
                ...prefix,
                value
            ])
        );

        if (variants.length > 32) {
            return [argumentsList];
        }
    }

    return variants;
}

function combineRelations(relations) {
    const kinds = new Set(
        relations.map(relation =>
            relation.kind
        )
    );

    if (kinds.size !== 1) {
        return null;
    }

    const kind = relations[0].kind;

    if (kind === "bounded") {
        const first = JSON.stringify(relations[0]);

        return relations.every(relation => JSON.stringify(relation) === first)
            ? relations[0]
            : Object.freeze({
                kind,
                amount: Math.min(
                    ...relations.map(relation => relation.amount)
                ),
                split: null,
                next: null
            });
    }

    if (kind === "decrement") {
        return Object.freeze({
            ...relations[0],
            amount: Math.min(...relations.map(relation => relation.amount))
        });
    }

    if (kind === "division") {
        return Object.freeze({
            ...relations[0],
            ratio: Math.max(
                ...relations.map(
                    relation =>
                        relation.ratio
                )
            ),
            floor: relations.every(
                relation =>
                    relation.floor === true
            )
        });
    }

    const first = JSON.stringify(
        relations[0]
    );

    return relations.every(relation =>
        JSON.stringify(relation) === first
    )
        ? relations[0]
        : null;
}

function parameterMeasure(parameter) {
    return Object.freeze({
        kind: "parameter",
        parameter,
        affine:
            createAffine(
                0,
                {
                    [parameter]: 1
                }
            )
    });
}

function intervalMeasures(parameters) {
    const measures = [];
    const reversed = [];

    // Los dos sentidos: `F(A, i, j)` con `i + 1` y `F(A, n, i)` con
    // `i + 1` recorren el mismo intervalo con los extremos en otro orden.
    // Los del orden de los parámetros se prefieren.
    for (
        let lowerIndex = 0;
        lowerIndex <
            parameters.length;
        lowerIndex++
    ) {
        for (
            let upperIndex = 0;
            upperIndex <
                parameters.length;
            upperIndex++
        ) {
            if (upperIndex === lowerIndex) {
                continue;
            }

            const lower =
                parameters[lowerIndex];
            const upper =
                parameters[upperIndex];

            (lowerIndex < upperIndex ? measures : reversed).push(
                Object.freeze({
                    kind: "interval",
                    lower,
                    upper,
                    ...(lowerIndex < upperIndex ? {} : { reversed: true }),
                    affine:
                        createAffine(
                            1,
                            {
                                [lower]: -1,
                                [upper]: 1
                            }
                        )
                })
            );
        }
    }

    return [...measures, ...reversed];
}

/**
 * Recursión que avanza un índice hasta el final de un arreglo
 * (`F(A, i + 1)` mientras `i < Longitud(A)`): la medida es lo que falta,
 * `Longitud(A) - i`. Sólo con arreglos de longitud estable.
 */
function lengthMeasures(scalars, stableArrays) {
    return stableArrays.flatMap(array =>
        scalars
            .map(index =>
                Object.freeze({
                    kind: "length",
                    array,
                    index,
                    affine:
                        createAffine(
                            0,
                            {
                                [lengthSymbol(array)]: 1,
                                [index]: -1
                            }
                        )
                })
            )
    );
}

function relationForCall(
    measure,
    parameters,
    argumentsList
) {
    const bounded = boundedRelationForCall(
        measure,
        parameters,
        argumentsList
    );

    if (bounded !== undefined) {
        return bounded;
    }

    const relation = compareAffineReduction(
        measure.affine,
        substituteAffine(
            measure.affine,
            parameters,
            argumentsList
        )
    );

    if (relation == null) {
        return generalizedReductionForCall(
            measure,
            parameters,
            argumentsList
        );
    }

    return relation.kind === "division" &&
        floorsMeasuredArgument(
            measure,
            parameters,
            argumentsList
        )
        ? Object.freeze({
            ...relation,
            floor: true
        })
        : relation;
}

/**
 * Argumentos con un valor acotado (`salida(id, desde, hasta)`, como el valor
 * de PARTICION en quicksort): la nueva medida es afín en ese valor, así que
 * sus extremos están en las esquinas. Si en cada esquina la medida baja al
 * menos 1 o queda en una constante de caso base (0 o 1), la llamada progresa:
 * la medida del subproblema está entre 0 y la medida menos 1.
 *
 * Devuelve `undefined` si no hay valores acotados, `null` si no se demuestra
 * el progreso y una relación «bounded» si se demuestra. Los solucionadores de
 * recurrencias no la interpretan como un decremento exacto.
 */
function boundedRelationForCall(measure, parameters, argumentsList) {
    const exits = new Map();

    for (const argument of argumentsList) {
        collectBoundedValues(argument, exits);
    }

    if (exits.size === 0) {
        return undefined;
    }

    if (exits.size > 3) {
        return null;
    }

    let corners = [new Map()];

    for (const [id, bounds] of exits) {
        corners = corners.flatMap(corner => [
            new Map([...corner, [id, bounds.low]]),
            new Map([...corner, [id, bounds.high]])
        ]);
    }

    let smallest = Infinity;

    for (const corner of corners) {
        const next = substituteAffine(
            measure.affine,
            parameters,
            argumentsList.map(argument =>
                replaceBoundedValues(argument, corner)
            )
        );

        if (next == null) {
            return null;
        }

        const relation = compareAffineReduction(measure.affine, next);

        if (relation?.kind === "decrement" && relation.amount >= 1) {
            smallest = Math.min(smallest, relation.amount);
            continue;
        }

        const constantOnly =
            Object.values(next.coefficients).every(value => value === 0);

        if (!constantOnly || next.constant > 1 || next.constant < 0) {
            return null;
        }
    }

    // La medida del subproblema como función del valor acotado: con un
    // único valor, dos llamadas complementarias (q - p y r - q) suman la
    // medida menos uno.
    const symbolic = exits.size === 1
        ? substituteAffine(
            measure.affine,
            parameters,
            argumentsList.map(argument =>
                replaceBoundedValues(
                    argument,
                    new Map([[[...exits.keys()][0], Cost.symbol([...exits.keys()][0])]])
                )
            )
        )
        : null;

    return Object.freeze({
        kind: "bounded",
        amount: Number.isFinite(smallest) ? smallest : 1,
        split: exits.size === 1 ? [...exits.keys()][0] : null,
        next: symbolic
    });
}

function collectBoundedValues(expression, exits) {
    if (expression == null || typeof expression !== "object") {
        return;
    }

    if (Array.isArray(expression)) {
        expression.forEach(item => collectBoundedValues(item, exits));
        return;
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        expression.name === EXIT_VALUE_CALL &&
        expression.args?.length === 3 &&
        expression.args[0]?.kind === CostExpressionKind.SYMBOL
    ) {
        exits.set(expression.args[0].name, {
            low: expression.args[1],
            high: expression.args[2]
        });
        return;
    }

    for (const value of Object.values(expression)) {
        collectBoundedValues(value, exits);
    }
}

function replaceBoundedValues(expression, corner) {
    if (expression == null || typeof expression !== "object") {
        return expression;
    }

    if (
        expression.kind === CostExpressionKind.CALL &&
        expression.name === EXIT_VALUE_CALL &&
        corner.has(expression.args?.[0]?.name)
    ) {
        return corner.get(expression.args[0].name);
    }

    switch (expression.kind) {
        case CostExpressionKind.SUM:
            return Cost.sum(expression.terms.map(term => replaceBoundedValues(term, corner)));
        case CostExpressionKind.DIFFERENCE:
            return Cost.difference(
                replaceBoundedValues(expression.left, corner),
                replaceBoundedValues(expression.right, corner)
            );
        case CostExpressionKind.PRODUCT:
            return Cost.product(expression.factors.map(factor => replaceBoundedValues(factor, corner)));
        case CostExpressionKind.GROUP:
            return Cost.group(replaceBoundedValues(expression.expression, corner));
        default:
            return expression;
    }
}

/**
 * Una división de la medida es entera cuando el argumento del parámetro medido
 * es `Piso(...)`: entonces la medida recorre enteros no negativos y alcanza
 * exactamente 0.
 */
function floorsMeasuredArgument(
    measure,
    parameters,
    argumentsList
) {
    if (measure?.kind !== "parameter") {
        return false;
    }

    let argument =
        argumentsList[
            parameters.indexOf(measure.parameter)
        ];

    while (argument?.kind === CostExpressionKind.GROUP) {
        argument = argument.expression;
    }

    const effect =
        argument?.kind === CostExpressionKind.CALL
            ? getStandardLibraryDefinition(argument.name)
                ?.symbolicEffect
            : null;

    return (
        effect?.kind ===
            StandardLibrarySymbolicEffect.ROUNDING &&
        effect.direction === "floor"
    );
}

const MEASURE_PREFERENCE = Object.freeze(["parameter", "interval", "length"]);

function compareMeasures(left, right) {
    if (left.kind !== right.kind) {
        return MEASURE_PREFERENCE.indexOf(left.kind) -
            MEASURE_PREFERENCE.indexOf(right.kind);
    }

    return measureWidth(left) -
        measureWidth(right);
}

function measureWidth(measure) {
    return Object.keys(
        measure.affine.coefficients
    ).length;
}
