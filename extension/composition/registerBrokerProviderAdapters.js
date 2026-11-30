import { requireFunction, requirePort } from "../../src/api/shared/application.js";
import {
    BrokerLLMProviderId,
    getBrokerLLMProviderDescriptor
} from "../../src/api/host/broker95-llm.js";
import { GroqBroker95LLMAdapter } from "../adapters/GroqBroker95LLMAdapter.js";
import { GeminiBroker95LLMAdapter } from "../adapters/GeminiBroker95LLMAdapter.js";
import { DeepSeekBroker95LLMAdapter } from "../adapters/DeepSeekBroker95LLMAdapter.js";
import { OllamaBroker95LLMAdapter } from "../adapters/OllamaBroker95LLMAdapter.js";
import { OpenAIBroker95LLMAdapter } from "../adapters/OpenAIBroker95LLMAdapter.js";
import { OpenAICompatibleBroker95LLMAdapter } from "../adapters/OpenAICompatibleBroker95LLMAdapter.js";
import { LMStudioBroker95LocalService } from "../adapters/LMStudioBroker95LocalService.js";
import { guardWorkspacePort, WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

const PROVIDER_OPERATIONS = Object.freeze([
    "generateContract", "reviewSubmission", "askSubmission",
    "evaluateSubmission", "chat", "testConnection"
]);
const BUILTIN_ADAPTERS = [
    [BrokerLLMProviderId.GROQ, GroqBroker95LLMAdapter, "brokerFetch", "brokerLlmTimeoutMs"],
    [BrokerLLMProviderId.GEMINI, GeminiBroker95LLMAdapter, "brokerGeminiFetch", "brokerGeminiLlmTimeoutMs"],
    [BrokerLLMProviderId.DEEPSEEK, DeepSeekBroker95LLMAdapter, "brokerDeepSeekFetch", "brokerDeepSeekLlmTimeoutMs"],
    [BrokerLLMProviderId.OLLAMA, OllamaBroker95LLMAdapter, "brokerOllamaFetch", "brokerOllamaLlmTimeoutMs"],
    [BrokerLLMProviderId.OPENAI, OpenAIBroker95LLMAdapter, "brokerOpenAIFetch", "brokerOpenAILlmTimeoutMs"]
];
const COMPATIBLE_FETCH_KEYS = [
    [BrokerLLMProviderId.LM_STUDIO, "brokerLmStudioFetch"],
    [BrokerLLMProviderId.XAI, "brokerXaiFetch"],
    [BrokerLLMProviderId.TOGETHER, "brokerTogetherFetch"],
    [BrokerLLMProviderId.ZAI, "brokerZaiFetch"],
    [BrokerLLMProviderId.HUGGING_FACE, "brokerHuggingFaceFetch"],
    [BrokerLLMProviderId.OPENROUTER, "brokerOpenRouterFetch"]
];

/**
 * Único registro de adaptadores del Host. El dominio sólo conoce el puerto y
 * los descriptores. Un adaptador recibe la credencial de su perfil, no acceso
 * a SecretStorage ni permisos para modificar la configuración.
 */
export function registerBrokerProviderAdapters({
    registry, configuration, availability, capabilities, developerLogger, options
}) {
    const requireProviderAccess = () => capabilities.require(WorkspaceCapability.USE_LLM_PROVIDER);
    const guardedFetch = fetcher => {
        const fetchRequest = requireFunction(fetcher ?? globalThis.fetch, "brokerProviderFetch");
        return (...args) => {
            requireProviderAccess();
            return fetchRequest(...args);
        };
    };
    const adapterOptions = (providerId, fetcher, timeoutMs) => ({
        providerId,
        configurationService: Object.freeze({
            resolvePrivateLlmSettings() {
                requireProviderAccess();
                return configuration.resolvePrivateLlmSettings(providerId);
            }
        }),
        availability: Object.freeze({
            recordSuccess: (...args) => availability.recordSuccess(...args),
            recordFailure: (...args) => availability.recordFailure(...args)
        }),
        fetch: guardedFetch(fetcher ?? options.brokerFetch),
        timeoutMs: timeoutMs ?? options.brokerLlmTimeoutMs,
        developerLogger
    });
    const compatibleFetch = key => options[key] ?? options.brokerOpenAICompatibleFetch;
    const adapters = options.brokerLlmPort != null ? [options.brokerLlmPort] : [
        ...BUILTIN_ADAPTERS.map(([id, Adapter, fetchKey, timeoutKey]) => new Adapter({
            ...adapterOptions(id, options[fetchKey], options[timeoutKey]),
            ...(id === BrokerLLMProviderId.OLLAMA ? { apiBaseUrl: options.brokerOllamaApiBaseUrl } : {})
        })),
        ...COMPATIBLE_FETCH_KEYS.map(([id, fetchKey]) => new OpenAICompatibleBroker95LLMAdapter(
            adapterOptions(id, compatibleFetch(fetchKey), options.brokerOpenAICompatibleLlmTimeoutMs)
        ))
    ];

    for (const adapter of adapters) {
        // askSubmission es opcional para puertos inyectados de compatibilidad.
        requirePort(adapter, "brokerLlmAdapter", [
            "getProviderId", ...PROVIDER_OPERATIONS.filter(operation => operation !== "askSubmission")
        ]);
        const providerId = adapter.getProviderId();

        if (!registry.has(providerId)) {
            const descriptor = options.brokerLlmPort != null ? options.brokerLlmProviderDescriptor : null;
            registry.register(descriptor ?? getBrokerLLMProviderDescriptor(providerId), Object.freeze({
                getProviderId: () => providerId,
                ...guardWorkspacePort(capabilities, WorkspaceCapability.USE_LLM_PROVIDER, adapter, PROVIDER_OPERATIONS)
            }));
        }
    }

    const discovery = options.brokerLmStudioLocalService ?? new LMStudioBroker95LocalService({
        configurationService: Object.freeze({
            resolvePrivateLlmEndpointSettings() {
                requireProviderAccess();
                return configuration.resolvePrivateLlmEndpointSettings(BrokerLLMProviderId.LM_STUDIO);
            }
        }),
        fetch: guardedFetch(compatibleFetch("brokerLmStudioFetch") ?? options.brokerFetch),
        timeoutMs: options.brokerLmStudioDiscoveryTimeoutMs,
        developerLogger
    });
    return guardWorkspacePort(capabilities, WorkspaceCapability.USE_LLM_PROVIDER, discovery, ["discoverModels"]);
}
