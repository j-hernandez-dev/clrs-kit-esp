import {
    requirePort
} from "../../src/api/shared/application.js";
import {
    BrokerConfigurationService,
    createBrokerPublicConfigurationView
} from "../../src/api/host/broker95.js";
import {
    BrokerLlmAvailabilityService,
    createBrokerPublicLlmAvailabilityView,
    BrokerLLMProviderRegistry
} from "../../src/api/host/broker95-llm.js";
import { VSCodeGlobalStateBrokerSettingsRepository } from "../adapters/VSCodeGlobalStateBrokerSettingsRepository.js";
import { VSCodeSecretStorageBrokerCredentialRepository } from "../adapters/VSCodeSecretStorageBrokerCredentialRepository.js";
import { registerBrokerProviderAdapters } from "./registerBrokerProviderAdapters.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

export function createBrokerProviders(host, lifecycle, storage, options) {
    const { capabilities, developerLogger } = host;
    const brokerSettingsRepository =
        options.brokerSettingsRepository ??
        new VSCodeGlobalStateBrokerSettingsRepository(
            storage.globalState
        );
    const brokerCredentialRepository =
        options.brokerCredentialRepository ??
        new VSCodeSecretStorageBrokerCredentialRepository(
            storage.secrets,
            { developerLogger }
        );
    let brokerConfigurationService;
    const brokerProviderRegistry =
        options.brokerProviderRegistry ??
        new BrokerLLMProviderRegistry({
            resolveSelectedProviderId: () => {
                capabilities.require(WorkspaceCapability.USE_LLM_PROVIDER);
                return brokerConfigurationService.getPublicSettings().providerId;
            },
            developerLogger
        });
    brokerConfigurationService =
        options.brokerConfigurationService ??
        new BrokerConfigurationService({
            settingsRepository:
                brokerSettingsRepository,
            credentialRepository:
                brokerCredentialRepository,
            providerRegistry:
                brokerProviderRegistry,
            developerLogger
        });

    requirePort(
        brokerConfigurationService,
        "brokerConfigurationService",
        [
            "initialize",
            "getPublicSettings",
            "getLlmStatus",
            "getPublicSnapshot",
            "setProvider",
            "setModel",
            "setBaseUrl",
            "setAudioPreferences",
            "setApiKey",
            "deleteApiKey",
            "resolvePrivateLlmSettings",
            "resolvePrivateLlmEndpointSettings",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(Object.freeze({
        dispose() {
            brokerConfigurationService
                .dispose();
        }
    }));

    const brokerConfiguration =
        createBrokerPublicConfigurationView(
            brokerConfigurationService
        );
    const brokerLlmAvailabilityService =
        options.brokerLlmAvailabilityService ??
        new BrokerLlmAvailabilityService({
            configuration: brokerConfiguration,
            developerLogger
        });

    requirePort(
        brokerLlmAvailabilityService,
        "brokerLlmAvailabilityService",
        [
            "getSnapshot",
            "getLlmStatus",
            "recordFailure",
            "recordSuccess",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(brokerLlmAvailabilityService);
    const brokerLlmAvailability =
        createBrokerPublicLlmAvailabilityView(
            brokerLlmAvailabilityService
        );
    const brokerLmStudioLocalService = registerBrokerProviderAdapters({
        registry: brokerProviderRegistry,
        configuration: brokerConfigurationService,
        availability: brokerLlmAvailabilityService,
        capabilities, developerLogger, options
    });
    const brokerLlmPort = brokerProviderRegistry;

    requirePort(
        brokerLlmPort,
        "brokerLlmProviderRegistry",
        [
            "generateContract",
            "reviewSubmission",
            "askSubmission",
            "evaluateSubmission",
            "chat",
            "testConnection"
        ]
    );

    return {
        brokerConfigurationService, brokerConfiguration, brokerProviderRegistry,
        brokerLlmAvailability, brokerLlmPort, brokerLmStudioLocalService
    };
}
