import { functionOfCost } from "../algebra/CostName.js";
import { withoutInternalMark } from "../algebra/InternalNameMark.js";
import { FunctionCostScenario } from "../function-summary/index.js";
import { enumerationOrder } from "../recurrence/EnumerationTree.js";
import { getMutualRecurrenceMeasure, UNPROVEN_MUTUAL_DESCENT } from "../recurrence/MutualRecurrenceSolver.js";
import {
    analyzeRecurrenceScenarios,
    RecurrenceBestStrategy
} from "../recurrence/RecurrenceScenarioAnalysis.js";
import { propagateScaleDecisions } from "../scenario/WitnessTransfer.js";
import { constantOrder, createUnknownOrder } from "./AsymptoticOrder.js";
import { composeAsymptoticOrder } from "./AsymptoticOrderComposer.js";
import {
    attachBestRecurrenceAnalysis,
    attachBestScenarioCost,
    attachFunctionCallComponent,
    attachRecurrenceAnalysis,
    attachRecurrenceScenarioProfile
} from "./CostAnalysisMetadata.js";
import { createSizeNormalizer } from "./FunctionCostDefinitions.js";
import { buildOrderReplacements } from "./FunctionOrderComposition.js";
import {
    attachLevels,
    ceilingWithSmallValues,
    constantArguments,
    createLevelSolver,
    levelSolution,
    resolveBestByWitness,
    resolveWithConstants,
    withinDomain
} from "./RecursionLevels.js";
import { witnessedWorstOrders } from "./RecursionWitnesses.js";
import { bestNeedsWitness, canResolveRecursiveBest } from "./RecursiveCostPolicy.js";

function isForcedMutualRecurrence(profile) {
    return (
        profile?.applicable === true &&
        profile.best
            ?.unboundedRecursivePaths === 1 &&
        profile.best
            ?.unboundedBasePaths === 0 &&
        profile.best
            ?.unknownPaths === 0 &&
        !profile.paths.some(path => path.worksOnlyWhenSmall)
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
                        functionOfCost(name),
                    recursiveNames:
                        new Set(
                            component.names.map(
                                functionOfCost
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
            } else if (system.sizeChange?.guardCyclesProven === false) {
                definition.recurrenceScenario = Object.freeze({
                    ...definition.recurrenceScenario,
                    terminationProven: false,
                    boundaryCompatible: false,
                    ...UNPROVEN_MUTUAL_DESCENT
                });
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
    const ceiling = ceilingWithSmallValues({
        functions, classifier, recurrenceSolver, name, definition, instantiation, callerContext,
        state, resolveFunction, provenanceId
    });

    if (ceiling != null && requested === FunctionCostScenario.LOWER) {
        return constantOrder();
    }

    // Con una constante se resuelve de nuevo: el orden general supone que crece.
    const constants = branch == null
        ? constantArguments(definition, instantiation, classifier, callerContext)
        : new Map();
    const recurrenceKey = [
        scenario, name, ...[...constants].map(([parameter, { value }]) => `${parameter}=${value}`)
    ].join(":");
    let abstractOrder = ceiling ?? state.recurrenceCache.get(recurrenceKey) ?? null;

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

            // El piso no se publica como análisis de la función.
            if (recurrence.applicable && scenario !== FunctionCostScenario.LOWER) {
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
