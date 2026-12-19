import { createUnknownOrder } from "./AsymptoticOrder.js";

export function isRecursiveDefinition(definition) {
    return Boolean(
        definition?.summary
            ?.directRecursion?.worst ||
        definition?.callGraphComponent
            ?.mutual
    );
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
