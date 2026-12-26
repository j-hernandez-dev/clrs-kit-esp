import { FunctionCostScenario } from "../function-summary/index.js";
import { getMutualRecurrenceMeasure } from "../recurrence/MutualRecurrenceSolver.js";
import { createRecurrenceAnalysis, RecurrenceAnalysisStatus } from "../recurrence/RecurrenceAnalysis.js";
import { createContext } from "./AsymptoticContext.js";
import { asymptoticOrderVariables, createUnknownOrder, formatOrder } from "./AsymptoticOrder.js";
import { composeAsymptoticOrder } from "./AsymptoticOrderComposer.js";
import { attachBestRecurrenceAnalysis, attachRecurrenceAnalysis } from "./CostAnalysisMetadata.js";
import { buildOrderReplacements } from "./FunctionOrderComposition.js";
import { constantArguments, helperCosts, smallLevelContext, withinDomain } from "./RecursionLevels.js";

/** Orden de las funciones que se llaman unas a otras. */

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
            const classify = changes => (name, expression, measure) => {
                const { bounds, node, sizeNormalizer } = functions.get(name);

                return classifier.classify(expression, createContext({
                    bounds,
                    resolveFunction,
                    functionName: name,
                    functionLocation: node.location,
                    provenanceId,
                    measure,
                    sizeNormalizer,
                    worstCallees: node.untransferredCallees?.best,
                    scenario,
                    state,
                    ...changes?.(measure)
                }));
            };

            result =
                system.ready
                    ? mutualRecurrenceSolver
                        .solve(
                            system,
                            functions,
                            classify(),
                            {
                                classifySmall: classify(smallLevelContext(state)),
                                costOf: helperCosts(functions)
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

    return withinDomain({
        order: composeAsymptoticOrder(result.order, replacements),
        definition, instantiation, replacements, classifier, callerContext, scenario, resolveFunction,
        // Un parámetro que el orden perdió al suponer que crece puede contar con
        // una constante; aquí no se resuelve de nuevo.
        lostConstants: [...constantArguments(definition, instantiation, classifier, callerContext).keys()]
            .some(name => !asymptoticOrderVariables(result.order).includes(name))
    });
}
