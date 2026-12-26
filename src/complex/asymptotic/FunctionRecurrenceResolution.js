import { CostExpressionFactory as Cost } from "../algebra/CostExpressionFactory.js";
import { enumerationOrder } from "../recurrence/EnumerationTree.js";
import { CostExpressionKind } from "../algebra/CostExpression.js";
import { constantOrder, createUnknownOrder, formatOrder, asymptoticOrderVariables } from "./AsymptoticOrder.js";
import { composeAsymptoticOrder } from "./AsymptoticOrderComposer.js";
import {
    createRecurrenceAnalysis,
    RecurrenceAnalysisStatus
} from "../recurrence/RecurrenceAnalysis.js";
import {
    analyzeRecurrenceScenarios,
    RecurrenceBestStrategy
} from "../recurrence/RecurrenceScenarioAnalysis.js";
import { getMutualRecurrenceMeasure } from "../recurrence/MutualRecurrenceSolver.js";
import { FunctionCostScenario, instantiateFunctionCostSummary } from "../function-summary/index.js";
import { createSizeNormalizer, definitionMeasure } from "./FunctionCostDefinitions.js";
import {
    bestNeedsWitness,
    canResolveRecursiveBest,
    isRecursiveDefinition,
    recursiveBestUnknown
} from "./RecursiveCostPolicy.js";
import { bestOfLevels, ordersWithConstants, witnessedWorstOrders } from "./RecursionWitnesses.js";
import { argumentsOutsideDomain, recursionOutsideDomain } from "./ArgumentDomain.js";
import { keptByLevels, propagateScaleDecisions } from "../scenario/WitnessTransfer.js";
import { measuredParameters } from "../recurrence/LevelToll.js";
import { createContext } from "./AsymptoticContext.js";
import { buildOrderReplacements } from "./FunctionOrderComposition.js";
import {
    attachRecurrenceScenarioProfile,
    attachBestScenarioCost,
    attachRecurrenceAnalysis,
    attachBestRecurrenceAnalysis,
    attachFunctionCallComponent
} from "./CostAnalysisMetadata.js";
import { withoutInternalMark } from "../algebra/InternalNameMark.js";
import { expressionSymbols } from "../algebra/CostExpressionSymbols.js";
import { substituteCostExpression } from "../algebra/CostExpressionSubstitution.js";
import { MEASURE_NAME } from "../algebra/MeasureName.js";
import { isConstantGrowthTerm } from "./GrowthTerm.js";

function attachMutualRecurrenceResults(
    result,
    functions,
    recurrenceRecords,
    scenario =
        FunctionCostScenario.WORST
) {
    for (const name of result.names) {
        const definition =
            functions.get(name);
        const measure =
            getMutualRecurrenceMeasure(
                result,
                name
            );
        const analysis =
            createRecurrenceAnalysis({
                status:
                    result.order?.known
                        ? RecurrenceAnalysisStatus
                            .SOLVED
                        : RecurrenceAnalysisStatus
                            .UNSUPPORTED,
                order:
                    result.order ??
                    createUnknownOrder(
                        result.code,
                        result.message
                    ),
                scenario,
                method:
                    result.method ??
                    null,
                code:
                    result.order?.known
                        ? null
                        : result.code,
                message:
                    result.order?.known
                        ? null
                        : result.message,
                measure,
                branches:
                    result.component
                        .internalEdges
                        .filter(edge =>
                            edge.caller ===
                            name
                        ).length,
                boundKind:
                    result.boundKind ??
                    "tight",
                characteristic:
                    result.characteristic ??
                    null,
                system:
                    result.recurrenceSystem ??
                    null,
                evidence: [
                    ...(result.evidence ?? []),
                    ...(definition
                        .recurrenceScenario
                        ?.evidence ?? [])
                ],
                soundness:
                    definition
                        .recurrenceScenario ??
                    null,
                location:
                    definition.node
                        .location
            });

        if (
            scenario ===
            FunctionCostScenario.BEST
        ) {
            attachBestRecurrenceAnalysis(
                definition.node,
                analysis
            );
        } else {
            attachRecurrenceAnalysis(
                definition.node,
                analysis
            );
        }

        if (
            scenario ===
                FunctionCostScenario.WORST &&
            !recurrenceRecords.some(
                record =>
                    record.node ===
                    definition.node
            )
        ) {
            recurrenceRecords.push({
                node:
                    definition.node,
                name,
                analysis
            });
        }
    }
}

function isForcedMutualRecurrence(profile) {
    return (
        profile?.applicable === true &&
        profile.best
            ?.unboundedRecursivePaths === 1 &&
        profile.best
            ?.unboundedBasePaths === 0 &&
        profile.best
            ?.unknownPaths === 0
    );
}

function completeMutualRecurrenceScenario(
    profile,
    system,
    bestForced
) {
    const strategy = bestForced
        ? RecurrenceBestStrategy
            .SAME_RECURRENCE
        : RecurrenceBestStrategy.UNKNOWN;
    const evidence = [
        ...(profile?.evidence ?? []),
        ...(system.sizeChange
            ?.evidence ?? []),
        "El caso base alcanzable y el descenso se demostraron sobre el componente recursivo completo."
    ];

    return Object.freeze({
        ...profile,
        terminationProven: true,
        componentTerminationProven: true,
        hasReachableBaseCase: true,
        measureWellFounded: true,
        boundaryCompatible: true,
        guardSeparatesBase:
            bestForced,
        code: null,
        message: null,
        best:
            Object.freeze({
                ...(profile?.best ?? {}),
                strategy,
                forcedAtScale:
                    bestForced
            }),
        evidence:
            Object.freeze([
                ...new Set(evidence)
            ])
    });
}

function sourceFunctionName(costName) {
    return String(costName).startsWith("T")
        ? String(costName).slice(1)
        : String(costName);
}

function componentResolutionRecord(
    result
) {
    return Object.freeze({
        componentId:
            result.component.id,
        names:
            result.names,
        status:
            result.order?.known
                ? "solved"
                : "unsupported",
        notation:
            result.order == null
                ? "O(?)"
                : formatOrder(
                    result.order
                ),
        order:
            result.order,
        method:
            result.method ?? null,
        reductionKind:
            result.reductionKind ??
            null,
        measures:
            result.measures,
        boundKind:
            result.boundKind ?? null,
        tight:
            result.tight ?? false,
        characteristic:
            result.characteristic ??
            null,
        system:
            result.recurrenceSystem ??
            null,
        code:
            result.order?.known
                ? null
                : result.code,
        message:
            result.order?.known
                ? null
                : result.message
    });
}

export function prepareFunctionRecurrences(
    mutualRecurrenceSolver,
    callGraph,
    functions
) {
    const systems = new Map();

    propagateScaleDecisions([...functions.values()].map(({ node }) => node));

    for (
        const component
        of callGraph.components
    ) {
        for (const name of component.names) {
            const definition =
                functions.get(name);

            definition.callGraphComponent =
                component;
            attachFunctionCallComponent(
                definition.node,
                component
            );

            if (!component.mutual) {
                attachRecurrenceScenarioProfile(
                    definition.node,
                    definition
                        .recurrenceScenario
                );

                attachLevels([definition]);

                if (
                    canResolveRecursiveBest(
                        definition
                    ) &&
                    !bestNeedsWitness(definition)
                ) {
                    attachBestScenarioCost(
                        definition.node,
                        definition.earlyExitBest
                            ? definition.summary.best
                            : null
                    );
                }
            }
        }

        if (!component.mutual) {
            continue;
        }

        const system =
            mutualRecurrenceSolver
                .prepare(
                    component,
                    functions
                );

        systems.set(
            component.id,
            system
        );

        for (const name of component.names) {
            const definition =
                functions.get(name);
            const measure =
                getMutualRecurrenceMeasure(
                    system,
                    name
                );

            definition.mutualMeasure =
                measure;

            definition.recurrenceScenario =
                analyzeRecurrenceScenarios({
                    name:
                        definition
                            .recurrenceDefinition
                            ?.name ??
                        sourceFunctionName(name),
                    recursiveNames:
                        new Set(
                            component.names.map(
                                sourceFunctionName
                            )
                        ),
                    measure,
                    flow:
                        definition
                            .recurrenceDefinition
                            ?.flow ??
                        null,
                    transitions:
                        system.relations
                            ?.filter(record =>
                                record.edge
                                    .caller ===
                                name
                            ).map(record =>
                                record.relation
                            ) ?? []
                });

            if (measure != null) {
                definition.sizeNormalizer =
                    createSizeNormalizer(
                        [definition.node],
                        [
                            ...definition.summary
                                .parameters.map(withoutInternalMark),
                            "n"
                        ]
                    );
            }
        }

        const componentTerminationProven =
            system.sizeChange?.proven === true &&
            system.sizeChange
                .guardCyclesProven === true &&
            component.names.some(name =>
                functions.get(name)
                    ?.recurrenceScenario
                    ?.terminationProven === true
            );
        const recursiveBestResolvable =
            componentTerminationProven &&
            component.names.every(name =>
                isForcedMutualRecurrence(
                    functions.get(name)
                        ?.recurrenceScenario
                )
            );

        for (const name of component.names) {
            const definition =
                functions.get(name);

            if (componentTerminationProven) {
                definition.recurrenceScenario =
                    completeMutualRecurrenceScenario(
                        definition
                            .recurrenceScenario,
                        system,
                        recursiveBestResolvable
                    );
            }

            attachRecurrenceScenarioProfile(
                definition.node,
                definition.recurrenceScenario
            );

            definition
                .recursiveBestResolvable =
                recursiveBestResolvable;

            if (recursiveBestResolvable) {
                attachBestScenarioCost(
                    definition.node
                );
            }
        }

        attachLevels(component.names.map(name => functions.get(name)));
    }

    return systems;
}

/** Anota qué conserva la recursión de estas funciones de un nivel al siguiente. */
function attachLevels(definitions) {
    const levels = keptByLevels(
        definitions.map(({ node }) => node),
        node => measuredParameters(definitionMeasure(
            definitions.find(definition => definition.node === node)
        ))
    );

    for (const { node } of definitions) {
        Object.defineProperty(node, "levels", { value: levels });
    }
}

export function resolveMutualScenario({
    classifier,
    mutualRecurrenceSolver,
    definition,
    instantiation,
    callerContext,
    functions,
    state,
    resolveFunction,
    provenanceId,
    provenanceRecord,
    scenario
}) {
    const component =
        definition
            .callGraphComponent;
    let result =
        state.componentCache
            .get(
                `${scenario}:${component.id}`
            ) ??
        null;

    if (result == null) {
        const system =
            state.componentSystems
                .get(component.id);
        const active =
            state.active[scenario];

        component.names.forEach(name =>
            active.add(name)
        );

        try {
            result =
                system.ready
                    ? mutualRecurrenceSolver
                        .solve(
                            system,
                            functions,
                            (
                                name,
                                expression,
                                measure
                            ) => {
                                const member =
                                    functions.get(
                                        name
                                    );
                                const context =
                                    createContext({
                                        bounds:
                                            member.bounds,
                                        resolveFunction,
                                        functionName: name,
                                        functionLocation:
                                            member.node
                                                .location,
                                        provenanceId,
                                        measure,
                                        sizeNormalizer:
                                            member
                                                .sizeNormalizer,
                                        worstCallees:
                                            member.node.untransferredCallees?.best,
                                        scenario,
                                        state
                                    });

                                return classifier
                                    .classify(
                                        expression,
                                        context
                                    );
                            },
                            { costOf: helperCosts(functions) }
                        )
                    : Object.freeze({
                        ...system,
                        solved: false
                    });
        } finally {
            component.names.forEach(name =>
                active.delete(name)
            );
        }

        state.componentCache.set(
            `${scenario}:${component.id}`,
            result
        );
        if (
            scenario ===
            FunctionCostScenario.WORST
        ) {
            state.componentRecords.push(
                componentResolutionRecord(
                    result
                )
            );
        }
        attachMutualRecurrenceResults(
            result,
            functions,
            state.recurrenceRecords,
            scenario
        );
    }

    if (!result.order?.known) {
        return createUnknownOrder(
            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
            `El componente recursivo ${component.names.join(", ")} fue reconocido, pero todavía no puede reducirse a un orden asintótico demostrable.`
        );
    }

    const measure =
        getMutualRecurrenceMeasure(
            result,
            definition.summary.name
        );
    const replacements =
        buildOrderReplacements(
            classifier,
            definition,
            instantiation,
            callerContext,
            measure,
            result.order,
            state.provenance,
            provenanceRecord
        );

    for (const order of replacements.values()) {
        if (!order.known) {
            return order;
        }
    }

    return withinDomain({
        order: composeAsymptoticOrder(result.order, replacements),
        definition, instantiation, replacements, classifier, callerContext, scenario, resolveFunction,
        // Un parámetro que el orden perdió al suponer que crece puede contar con
        // una constante; aquí no se resuelve de nuevo.
        lostConstants: [...constantArguments(definition, instantiation, classifier, callerContext).keys()]
            .some(name => !asymptoticOrderVariables(result.order).includes(name))
    });
}

export function resolveRecursiveScenario({
    functions,
    classifier,
    recurrenceSolver,
    name,
    definition,
    instantiation,
    callerContext,
    state,
    resolveFunction,
    provenanceId,
    provenanceRecord,
    scenario: requested,
    branch = null
}) {
    const scenario = branch ?? requested;
    // Con una constante se resuelve de nuevo: el orden general supone que crece.
    const constants = branch == null
        ? constantArguments(definition, instantiation, classifier, callerContext)
        : new Map();
    const recurrenceKey = [
        scenario, name, ...[...constants].map(([parameter, { value }]) => `${parameter}=${value}`)
    ].join(":");
    let abstractOrder =
        state.recurrenceCache
            .get(recurrenceKey) ??
        null;

    if (abstractOrder == null && constants.size > 0) {
        abstractOrder = resolveWithConstants(constants, {
            functions, classifier, recurrenceSolver, name, definition, state, resolveFunction, provenanceId
        })[scenario];
        state.recurrenceCache.set(recurrenceKey, abstractOrder);
    }

    if (abstractOrder == null) {
        const active =
            state.active[scenario];

        active.add(name);

        try {
            const solve = createLevelSolver({
                functions, classifier, recurrenceSolver, name, definition, state, resolveFunction, provenanceId
            });

            if (bestNeedsWitness(definition) && scenario !== FunctionCostScenario.WORST) {
                abstractOrder = resolveBestByWitness(definition, name, solve, state)[scenario];
            }

            const recurrence = abstractOrder != null
                ? { applicable: false }
                : solve(definition.node.costExpression, scenario);

            abstractOrder ??=
                recurrence.applicable
                    ? recurrence.order
                        .known
                        ? recurrence.order
                        : createUnknownOrder(
                            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
                            `La recurrencia de ${name} fue reconocida, pero todavía no puede reducirse a un orden asintótico demostrable.`
                        )
                    : solve.classify(definition.node.simplifiedCostExpression, scenario);

            if (recurrence.applicable) {
                if (
                    scenario ===
                    FunctionCostScenario.BEST
                ) {
                    attachBestRecurrenceAnalysis(
                        definition.node,
                        recurrence.analysis
                    );
                } else {
                    attachRecurrenceAnalysis(
                        definition.node,
                        recurrence.analysis
                    );
                }

                if (
                    scenario ===
                        FunctionCostScenario.WORST &&
                    recurrence.bestLower != null &&
                    !Object.hasOwn(definition.node, "recursiveBestLower")
                ) {
                    Object.defineProperty(
                        definition.node,
                        "recursiveBestLower",
                        { value: recurrence.bestLower }
                    );
                }

                if (
                    scenario ===
                        FunctionCostScenario.WORST &&
                    recurrence.order.known && !definition.recurrenceScenario?.euclidean &&
                    !definition.recurrenceScenario?.enumeration &&
                    !Object.hasOwn(definition.node, "witnessWorstOrders")
                ) {
                    Object.defineProperty(definition.node, "witnessWorstOrders", {
                        value: Object.freeze(
                            witnessedWorstOrders(definition.node, name, levelSolution(definition, solve))
                        )
                    });
                }

                if (
                    scenario ===
                        FunctionCostScenario.WORST &&
                    !state.recurrenceRecords
                        .some(record =>
                            record.node ===
                            definition.node
                        )
                ) {
                    state.recurrenceRecords
                        .push({
                            node:
                                definition.node,
                            name,
                            analysis:
                                recurrence.analysis
                        });
                }
            }
        } finally {
            active.delete(name);
        }

        state.recurrenceCache.set(
            recurrenceKey,
            abstractOrder
        );
    }

    if (abstractOrder.known && definition.recurrenceScenario?.enumeration) {
        return enumerationOrder(definition.recurrenceScenario.enumeration, instantiation.bindings);
    }
    if (!abstractOrder.known) {
        return abstractOrder;
    }

    const replacements =
        buildOrderReplacements(
            classifier,
            definition,
            instantiation,
            callerContext,
            null,
            abstractOrder,
            state.provenance,
            provenanceRecord
        );

    for (const order of replacements.values()) {
        if (!order.known) {
            return order;
        }
    }

    return withinDomain({
        order: composeAsymptoticOrder(abstractOrder, replacements),
        definition, instantiation, replacements, classifier, callerContext, resolveFunction,
        scenario: requested,
        branchIsFixed: branch != null
    });
}

/**
 * Parámetros ajenos a la medida que reciben una constante y de los que depende el
 * costo.
 */
function constantArguments(definition, instantiation, classifier, callerContext) {
    const measured = new Set(measuredParameters(definitionMeasure(definition)));
    const { constants } = outsideDomainOf(definition, instantiation, classifier, callerContext);

    return new Map([...constants].filter(([name]) => !measured.has(name)));
}

function outsideDomainOf(definition, { bindings }, classifier, callerContext, except = new Set()) {
    const given = new Map(bindings.map(({ name, expression }) => [name, expression]));

    return argumentsOutsideDomain(
        definition,
        name => except.has(name) ? null : given.get(name),
        callerContext,
        (expression, context) => classifier.classify(expression, context)
    );
}

function resolveWithConstants(constants, options) {
    const { name, definition, state } = options;
    const scenarios = [FunctionCostScenario.WORST, FunctionCostScenario.LOWER]
        .filter(item => !state.active[item].has(name));

    scenarios.forEach(item => state.active[item].add(name));

    try {
        return ordersWithConstants(
            definition.node,
            levelSolution(definition, createLevelSolver({ ...options, constants })),
            ![...constants.keys()].some(parameter => definition.node.scaleDecided?.has(parameter))
        );
    } finally {
        scenarios.forEach(item => state.active[item].delete(name));
    }
}

/** Lo que queda del orden de una recursión con los argumentos de quien la llama. */
function withinDomain({
    order, definition, instantiation, replacements, classifier, callerContext, scenario, resolveFunction,
    branchIsFixed = false, lostConstants = false
}) {
    const measured = new Set(measuredParameters(definitionMeasure(definition)));
    const { constants } = outsideDomainOf(definition, instantiation, classifier, callerContext);
    // El signo de la medida ya cuenta al sustituirla.
    const { unbounded } = outsideDomainOf(definition, instantiation, classifier, callerContext, measured);
    const decided = [...constants.keys()].some(name =>
        measured.has(name) && definition.node.scaleDecided?.has(name)
    );
    // Con una medida que no crece (`F(0, n)`) la recursión puede quedarse en su
    // caso base, sin el trabajo de ningún nivel.
    const still = replacements.get(MEASURE_NAME)?.terms.every(isConstantGrowthTerm) === true &&
        !order.terms.every(isConstantGrowthTerm);

    return recursionOutsideDomain(
        order,
        scenario,
        { constant: decided && !branchIsFixed || still, unbounded: unbounded || lostConstants },
        () => resolveFunction(
            definition.summary.name,
            definition.summary.parameters.map(name =>
                instantiation.bindings.find(binding => binding.name === name)?.expression
            ),
            callerContext,
            FunctionCostScenario.WORST
        )
    );
}

/**
 * Parámetros de los que depende una magnitud del costo: ella misma, los dos
 * extremos de un segmento (`r - p`) o el arreglo cuya longitud nombra. `null`
 * si no se reconoce.
 */
function parametersBehind(definition, variable) {
    const { parameters } = definition.summary;
    const names = variable.split(" - ");

    if (names.every(name => parameters.includes(name))) {
        return names;
    }

    const size = definition.sizeNormalizer?.entries()
        .find(entry => entry.alias === variable)?.expression;
    const behind = size == null
        ? []
        : [...expressionSymbols(size)].filter(name => parameters.includes(name));

    return behind.length === 0 ? null : behind;
}

/**
 * Resuelve la recurrencia de una función con distintos costos por nivel y, si
 * se indican, con `constants` en algunos de sus parámetros.
 *
 * @returns {{ (equation: object, scenario: string, options?: object): object,
 *   classify: (expression: object, scenario: string) => object }}
 */
function createLevelSolver({
    functions, classifier, recurrenceSolver, name, definition, state, resolveFunction, provenanceId,
    constants = new Map()
}) {
    const { node, recurrenceDefinition } = definition;
    const measure = recurrenceDefinition?.measure ?? null;
    const contexts = new Map();
    const contextOf = scenario => {
        if (!contexts.has(scenario)) {
            contexts.set(scenario, createContext({
                bounds: definition.bounds,
                resolveFunction,
                functionName: name,
                functionLocation: node.location,
                provenanceId,
                measure,
                sizeNormalizer: definition.sizeNormalizer,
                worstCallees: node.untransferredCallees?.best,
                scenario,
                state
            }));
        }

        return contexts.get(scenario);
    };
    const classify = (expression, scenario) => classifier.classify(
        constants.size === 0 ? expression : substituteCostExpression(expression, constants),
        contextOf(scenario)
    );

    return Object.assign((equation, scenario, { lowerBound = false } = {}) =>
        recurrenceSolver.solve(equation, {
            functionName: name,
            classify: expression => classify(expression, scenario),
            measure,
            soundness: definition.recurrenceScenario ?? recurrenceDefinition?.soundness ?? null,
            scenario,
            lowerBound,
            parametersBehind: variable => parametersBehind(definition, variable),
            costOf: helperCosts(functions),
            constants: new Set(constants.keys()),
            location: node.location
        }), { classify });
}

/** Costo de peor caso de cada llamada a un auxiliar; `null` si es recursivo. */
function helperCosts(functions) {
    return call => {
        const definition = functions.get(call.name);

        if (definition == null || isRecursiveDefinition(definition)) {
            return null;
        }

        const { complete, expression } = instantiateFunctionCostSummary(
            definition.summary, call.args, FunctionCostScenario.WORST, { allowMissing: true }
        );

        return complete ? expression.right ?? expression : null;
    };
}

/** `T(…) = expression`, o el costo directo si no vuelve a llamarse. */
function levelSolution(definition, solve) {
    const equation = definition.node.costExpression;
    const withCost = expression => equation.kind === CostExpressionKind.RECURRENCE
        ? Cost.recurrence(equation.left, expression)
        : Cost.equation(equation.left, expression);

    return (expression, scenario, options) => {
        const solved = solve(withCost(expression), scenario, options);

        return solved.applicable
            ? { order: solved.order, analysis: solved.analysis }
            : { order: solve.classify(expression, scenario), analysis: null };
    };
}

/** Órdenes del mejor caso y de lo que cuesta al menos toda ejecución. */
function resolveBestByWitness(definition, name, solve, state) {
    const { node } = definition;
    const best = bestOfLevels(node, name, levelSolution(definition, solve));
    const orders = {
        [FunctionCostScenario.BEST]: best?.order ?? recursiveBestUnknown(name),
        [FunctionCostScenario.LOWER]: best?.lower ?? constantOrder()
    };

    for (const [scenario, order] of Object.entries(orders)) {
        state.recurrenceCache.set(`${scenario}:${name}`, order);
    }

    if (best != null && !Object.hasOwn(node, "bestByLevels")) {
        Object.defineProperty(node, "bestByLevels", { value: Object.freeze(best) });
        attachBestScenarioCost(node, Cost.equation(node.costExpression.left, best.expression));

        if (best.analysis != null) {
            attachBestRecurrenceAnalysis(node, best.analysis);
        }
    }

    return orders;
}
