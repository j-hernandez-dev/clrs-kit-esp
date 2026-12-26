import { RecurrenceBestStrategy } from "../recurrence/RecurrenceScenarioAnalysis.js";
import { createUnknownOrder } from "./AsymptoticOrder.js";

export function isRecursiveDefinition(definition) {
    return Boolean(
        definition?.summary
            ?.directRecursion?.worst ||
        definition?.callGraphComponent
            ?.mutual
    );
}

/** El mejor caso de la recursión se busca entre las entradas testigo. */
export function bestNeedsWitness(definition) {
    return !definition?.callGraphComponent?.mutual &&
        definition?.recurrenceScenario?.best?.strategy === RecurrenceBestStrategy.WITNESS;
}

export function canResolveRecursiveBest(definition) {
    if (
        definition?.callGraphComponent
            ?.mutual
    ) {
        return definition
            .recursiveBestResolvable === true;
    }

    return (
        definition?.earlyExitBest === true ||
        bestNeedsWitness(definition) ||
        definition?.node?.recurrenceAnalysis?.method === "conserved-split" ||
        definition?.recurrenceScenario?.best?.forcedAtScale === true
    );
}

export function recursiveBestUnknown(name) {
    return createUnknownOrder(
        "CLRS_SCENARIO_RECURSIVE_BEST_UNPROVEN",
        `El mejor caso asintótico de ${name} debe demostrarse para entradas del mismo tamaño; un caso base pequeño no constituye por sí solo el mejor caso.`
    );
}
