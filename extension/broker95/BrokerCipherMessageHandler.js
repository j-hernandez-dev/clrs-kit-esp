import { applicationFailure, applicationSuccess, requirePort } from "../../src/api/shared/application.js";
import {
    BrokerHostMessageType, BrokerWebviewMessageType, createBrokerHostMessage
} from "../../src/api/shared/broker95-protocol.js";
import { createBrokerLlmConfigurationStatus } from "../../src/api/host/broker95.js";
import { assertBrokerLlmAvailable, BrokerLLMProviderId } from "../../src/api/host/broker95-llm.js";

const CONFIGURATION_COMMANDS = Object.freeze({
    [BrokerWebviewMessageType.SET_PROVIDER]: ["setProvider", "providerId"],
    [BrokerWebviewMessageType.SET_MODEL]: ["setModel", "model"],
    [BrokerWebviewMessageType.SET_BASE_URL]: ["setBaseUrl", "baseUrl"],
    [BrokerWebviewMessageType.SET_AUDIO]: ["setAudioPreferences", null],
    [BrokerWebviewMessageType.SET_API_KEY]: ["setApiKey", "apiKey"],
    [BrokerWebviewMessageType.DELETE_API_KEY]: ["deleteApiKey"]
});
const TEST_CONNECTION = BrokerWebviewMessageType.TEST_LLM_CONNECTION;
const DISCOVER_MODELS = BrokerWebviewMessageType.DISCOVER_LM_STUDIO_MODELS;

/** Casos de uso de Configuración/CIPHER; no recibe la partida ni el repositorio de secretos. */
export class BrokerCipherMessageHandler {
    #configuration;
    #commands;
    #connection;
    #discovery;
    #transport;
    #probes = new Map();
    #mutations = 0;

    constructor({ configuration, configurationCommands, llm, lmStudioLocalService }, transport) {
        this.#configuration = configuration;
        this.#commands = optionalPort(configurationCommands, "brokerConfigurationCommands",
            Object.values(CONFIGURATION_COMMANDS).map(([method]) => method));
        this.#connection = optionalPort(llm, "brokerLlmPort", ["testConnection"]);
        this.#discovery = optionalPort(lmStudioLocalService, "lmStudioLocalService", ["discoverModels"]);
        this.#transport = transport;
    }

    get mutating() {
        return this.#mutations > 0;
    }

    handles(type) {
        return type === TEST_CONNECTION || type === DISCOVER_MODELS ||
            Object.hasOwn(CONFIGURATION_COMMANDS, type);
    }

    handle(panel, message) {
        const { type } = message;
        if (type !== BrokerWebviewMessageType.SET_AUDIO) {
            const denied = this.#transport.checkProviderAccess();
            if (denied) { return this.#transport.deny(panel, message, denied); }
        }
        if (type === TEST_CONNECTION) {
            if (!this.#connection) { return this.#transport.unavailable(panel, message); }
            return this.#probe(panel, message, {
                operation: "llm/test-connection",
                reply: BrokerHostMessageType.LLM_CONNECTION_RESULT,
                code: "BROKER95_LLM_CONNECTION_TEST_FAILED",
                failure: "No fue posible comprobar el enlace con CIPHER.",
                perform: async signal => {
                    const { settings } = this.#configuration.getSnapshot();
                    assertBrokerLlmAvailable(createBrokerLlmConfigurationStatus(settings));
                    const { providerId, model, output } = await this.#connection.testConnection({
                        requestId: message.requestId, model: settings.model
                    }, { signal });
                    const value = { providerId, model, connected: true };
                    return { value, payload: { ...value, message: output.message } };
                }
            });
        }
        if (type === DISCOVER_MODELS) {
            if (!this.#discovery) { return this.#transport.unavailable(panel, message); }
            return this.#probe(panel, message, {
                operation: "llm/discover-lm-studio-models",
                reply: BrokerHostMessageType.LM_STUDIO_MODELS,
                code: "BROKER95_LM_STUDIO_DISCOVERY_FAILED",
                failure: "No fue posible consultar los modelos de LM Studio.",
                perform: async signal => {
                    if (this.#configuration.getSnapshot().settings.providerId !== BrokerLLMProviderId.LM_STUDIO) {
                        const error = new Error("LM Studio model discovery requires the active LM Studio provider.");
                        error.code = "BROKER95_LM_STUDIO_NOT_SELECTED";
                        error.publicMessage = "Selecciona LM Studio antes de buscar modelos locales.";
                        throw error;
                    }
                    const payload = await this.#discovery.discoverModels({ signal });
                    return { value: payload, payload };
                }
            });
        }
        return this.#applyConfiguration(panel, message);
    }

    cancelPanel(panel) {
        for (const [type, probe] of this.#probes) {
            if (probe.panel === panel) {
                this.#probes.delete(type);
                probe.controller.abort();
            }
        }
    }

    async #applyConfiguration(panel, message) {
        const { type, requestId, payload } = message;
        if (!this.#commands || !Object.hasOwn(CONFIGURATION_COMMANDS, type)) {
            return this.#transport.unavailable(panel, message);
        }
        const [method, key] = CONFIGURATION_COMMANDS[type];
        this.#mutations++;
        try {
            if (key === undefined) { await this.#commands[method](); }
            else { await this.#commands[method](key === null ? payload : payload[key]); }

            if (!this.#transport.isCurrent(panel)) { return stale(); }
            const { settings, llmStatus } = this.#configuration.getSnapshot();
            await panel.postMessage(createBrokerHostMessage({
                type: BrokerHostMessageType.SETTINGS_UPDATED, requestId, payload: { settings }
            }));
            if (!this.#transport.isCurrent(panel)) { return stale(); }
            await panel.postMessage(createBrokerHostMessage({
                type: BrokerHostMessageType.LLM_STATUS, payload: { llmStatus }
            }));
            return applicationSuccess({ settings, llmStatus });
        } catch (error) {
            await this.#transport.error(panel, error, requestId, type, null,
                error?.publicMessage ?? "No fue posible guardar la configuración de BROKER.95.");
            return applicationFailure(error);
        } finally {
            this.#mutations--;
        }
    }

    async #probe(panel, message, { operation, reply, code, failure, perform }) {
        const { type, requestId } = message;
        this.#probes.get(type)?.controller.abort();
        const controller = new AbortController();
        const probe = { panel, controller };
        this.#probes.set(type, probe);
        this.#status(panel, "busy", operation);
        const isCurrent = () => this.#probes.get(type) === probe && this.#transport.isCurrent(panel);
        try {
            const { value, payload } = await perform(controller.signal);
            if (!isCurrent()) { return stale(); }
            await panel.postMessage(createBrokerHostMessage({ type: reply, requestId, payload }));
            return applicationSuccess(value);
        } catch (error) {
            if (!isCurrent()) { return stale(); }
            await this.#transport.error(panel, error, requestId, type,
                error?.code ?? code, error?.publicMessage ?? failure);
            return applicationFailure(error);
        } finally {
            if (this.#probes.get(type) === probe) {
                this.#probes.delete(type);
                if (this.#probes.size === 0 && this.#transport.isCurrent(panel)) {
                    this.#status(panel, "idle", null);
                }
            }
        }
    }

    #status(panel, status, operation) {
        this.#transport.emit(panel, createBrokerHostMessage({
            type: BrokerHostMessageType.OPERATION_STATUS, payload: { status, operation }
        }));
    }
}

function optionalPort(value, name, methods) {
    return value == null ? null : requirePort(value, name, methods);
}

function stale() {
    return applicationSuccess({ ignored: true, reason: "stale-panel" });
}
