import { createBrokerLearningContractGenerationRequest } from "../../src/broker95/contracts/BrokerContractGenerationRequest.js";
import { createGenerateContractRequest } from "../../src/broker95/llm/BrokerLLMRequest.js";
import { brokerLearningRouteCatalogs } from "../../src/broker95/learning/BrokerLearningRouteCatalogs.js";
import {
    BrokerLearningRouteId,
    createInitialBrokerLearningRoutesProgress
} from "../../src/broker95/learning/BrokerLearningRoutesProgress.js";
import {
    linkBrokerLearningRouteContract,
    resolveBrokerLearningRouteAttempt
} from "../../src/broker95/learning/BrokerLearningRoutesProgressTransition.js";

// Usa las transiciones canónicas; no habilita artificialmente ninguna lección.
export function* brokerLearningRequestCorpus(model) {
    const catalogs = brokerLearningRouteCatalogs;
    const options = { catalogs };
    let progress = createInitialBrokerLearningRoutesProgress(options);
    let contractId = 0;

    for (const routeId of [BrokerLearningRouteId.PROGRAMMING, BrokerLearningRouteId.ALGORITHMS]) {
        for (const lesson of catalogs[routeId].listLessons()) {
            const identity = { routeId, sectionId: lesson.sectionId, lessonId: lesson.id, contractId: ++contractId };
            const create = (repair = null) => createBrokerLearningContractGenerationRequest({
                requestId: `learning:${routeId}:${lesson.id}`,
                model, learningProgress: progress, learningRouteId: routeId, lessonId: lesson.id, repair
            }, options);
            const source = create();
            yield {
                routeId, lesson, source, request: createGenerateContractRequest(source), repair: createGenerateContractRequest(create({
                    attempt: 2,
                    validationCode: "BROKER95_LEARNING_CONTRACT_CURRICULUM_FUTURE_KNOWLEDGE",
                    previousDraft: { description: "BORRADOR_PRIVADO".repeat(300) }
                }))
            };
            progress = resolveBrokerLearningRouteAttempt(
                linkBrokerLearningRouteContract(progress, { ...identity, createdAt: "2026-01-01T00:00:00Z" }, options),
                { ...identity, score: 90, resolvedAt: "2026-01-01T00:01:00Z" }, options
            );
        }
    }
}
