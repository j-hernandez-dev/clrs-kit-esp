import { createUnknownOrder, formatOrder } from "./AsymptoticOrder.js";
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
import { FunctionCostScenario } from "../function-summary/index.js";
import { createSizeNormalizer } from "./FunctionCostDefinitions.js";
import { canResolveRecursiveBest } from "./RecursiveCostPolicy.js";
import { createContext } from "./AsymptoticContext.js";
import { buildOrderReplacements } from "./FunctionOrderComposition.js";
import {
    attachRecurrenceScenarioProfile,
    attachBestScenarioCost,
    attachRecurrenceAnalysis,
    attachBestRecurrenceAnalysis,
    attachFunctionCallComponent
} from "./CostAnalysisMetadata.js";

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

                if (
                    canResolveRecursiveBest(
                        definition
                    )
                ) {
                    attachBestScenarioCost(
                        definition.node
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
                                .parameters,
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
    }

    return systems;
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
                                        scenario,
                                        state
                                    });

                                return classifier
                                    .classify(
                                        expression,
                                        context
                                    );
                            }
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

    return composeAsymptoticOrder(
        result.order,
        replacements
    );
}

export function resolveRecursiveScenario({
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
    scenario
}) {
    const recurrenceKey =
        `${scenario}:${name}`;
    let abstractOrder =
        state.recurrenceCache
            .get(recurrenceKey) ??
        null;

    if (abstractOrder == null) {
        const active =
            state.active[scenario];

        active.add(name);

        try {
            const context =
                createContext({
                    bounds:
                        definition.bounds,
                    resolveFunction,
                    functionName: name,
                    functionLocation:
                        definition.node.location,
                    provenanceId,
                    measure:
                        definition
                            .recurrenceDefinition
                            ?.measure ??
                        null,
                    sizeNormalizer:
                        definition
                            .sizeNormalizer,
                    scenario,
                    state
                });
            const recurrence =
                recurrenceSolver.solve(
                    definition.node
                        .costExpression,
                    {
                        functionName: name,
                        classify:
                            expression =>
                                classifier
                                    .classify(
                                        expression,
                                        context
                                    ),
                        measure:
                            definition
                                .recurrenceDefinition
                                ?.measure ??
                            null,
                        soundness:
                            definition
                                .recurrenceScenario ??
                            definition
                                .recurrenceDefinition
                                ?.soundness ??
                            null,
                        scenario,
                        location:
                            definition.node
                                .location
                    }
                );

            abstractOrder =
                recurrence.applicable
                    ? recurrence.order
                        .known
                        ? recurrence.order
                        : createUnknownOrder(
                            "CLRS_ASYMPTOTIC_RECURRENCE_UNRESOLVED",
                            `La recurrencia de ${name} fue reconocida, pero todavía no puede reducirse a un orden asintótico demostrable.`
                        )
                    : classifier
                        .classify(
                            definition.node
                                .simplifiedCostExpression,
                            context
                        );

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

    return composeAsymptoticOrder(
        abstractOrder,
        replacements
    );
}
