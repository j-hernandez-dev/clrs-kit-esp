// Reglas y referencias públicas de BROKER.95 para su presentación.
export {
    BROKER_DEFAULT_AUDIO_PREFERENCES,
    normalizeBrokerAudioPreferences
} from "../../broker95/configuration/BrokerSettings.js";
export { calculateBrokerPayout } from "../../broker95/core/BrokerPaymentRules.js";
export {
    BROKER_DEFAULT_LEARNING_ROUTE_ID,
    BROKER_LEARNING_ROUTE_IDS
} from "../../broker95/learning/BrokerLearningRoutesProgress.js";
export {
    BROKER_DEFAULT_LLM_PROVIDER_ID,
    listBrokerLLMProviderDescriptors
} from "../../broker95/llm/BrokerLLMProvider.js";
