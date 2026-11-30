import {
    randomUUID
} from "node:crypto";

import {
    applicationFailure,
    applicationSuccess,
    requireFunction,
    requirePort
} from "../../src/api/shared/application.js";
import {
    BrokerHostMessageType,
    BrokerWebviewRequestGuard,
    BrokerWebviewMessageType,
    createBrokerHostMessage,
    parseBrokerWebviewMessage
} from "../../src/api/shared/broker95-protocol.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { BrokerCipherMessageHandler } from "../broker95/BrokerCipherMessageHandler.js";
import { BrokerGameMessageHandler } from "../broker95/BrokerGameMessageHandler.js";

export class BrokerCommandController {

    constructor(options = {}) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check"]);
        this.host = requirePort(
            options.host,
            "brokerHost",
            ["createPanel"]
        );
        this.presenter = requirePort(
            options.presenter,
            "notificationPresenter",
            ["present"]
        );
        this.gameSession = requirePort(
            options.gameSession,
            "brokerGameSession",
            ["getState", "subscribe"]
        );
        this.configuration = requirePort(
            options.configuration,
            "brokerPublicConfiguration",
            ["getSnapshot", "subscribe"]
        );
        this.learningCatalogs = options.learningCatalogs;
        const transport = {
            isCurrent: panel => !this.disposed && panel === this.panel,
            unavailable: (panel, message) => this.#operationUnavailable(panel, message),
            deny: (panel, message, error) => this.#denyRequest(panel, message, error),
            emit: (panel, event) => this.#postEvent(panel, event),
            error: (...args) => this.#postError(...args)
        };
        const { gameSession, configuration, learningCatalogs, contractCycle, learningContractService,
            economy, submissionReview, submissionAsk, submissionPush } = options;
        this.gameMessages = new BrokerGameMessageHandler({
            gameSession, configuration, learningCatalogs, contractCycle, learningContractService,
            economy, submissionReview, submissionAsk, submissionPush
        }, {
            ...transport,
            checkAccess: () => this.capabilities.check(WorkspaceCapability.USE_BROKER)
        });
        this.cipherMessages = new BrokerCipherMessageHandler({
            configuration, configurationCommands: options.configurationCommands,
            llm: options.llm, lmStudioLocalService: options.lmStudioLocalService
        }, {
            ...transport,
            checkProviderAccess: () => this.capabilities.check(WorkspaceCapability.USE_LLM_PROVIDER)
        });
        this.initialize = requireFunction(
            options.initialize,
            "initializeBroker95"
        );
        this.createSessionId =
            requireFunction(
                options.createSessionId ??
                    defaultSessionId,
                "createBrokerSessionId"
            );
        this.developerLogger =
            options.developerLogger ??
            console;
        this.performanceMonitor =
            options.performanceMonitor == null
                ? null
                : requirePort(
                    options.performanceMonitor,
                    "performanceMonitor",
                    ["now", "record"]
                );
        this.requestGuard = requirePort(
            options.requestGuard ??
                new BrokerWebviewRequestGuard(),
            "brokerWebviewRequestGuard",
            ["begin", "reset"]
        );
        this.panel = null;
        this.extensionContext = null;
        this.panelResources = [];
        this.sessionId = null;
        this.webviewReady = false;
        this.webviewOpenedAt = null;
        this.disposed = false;
    }

    open(context) {
        const denied = this.capabilities.check(WorkspaceCapability.USE_BROKER);
        if (denied) { return this.#presentFailure(denied); }

        if (this.disposed) {
            return this.#presentFailure(
                new Error(
                    "BROKER.95 command controller is disposed."
                )
            );
        }

        if (this.panel) {
            this.panel.reveal();

            return applicationSuccess({
                panel: this.panel,
                sessionId: this.sessionId,
                reused: true
            });
        }

        try {
            const panel = requirePort(
                this.host.createPanel(context),
                "brokerPanel",
                [
                    "postMessage",
                    "onMessage",
                    "onDispose",
                    "reveal",
                    "dispose"
                ]
            );

            this.panel = panel;
            this.extensionContext = context;
            this.sessionId =
                normalizeSessionId(
                    this.createSessionId()
                );
            this.webviewReady = false;
            this.webviewOpenedAt =
                this.performanceMonitor?.now() ??
                null;
            this.panelResources = [
                panel.onMessage(message => {
                    void this.handleMessage(
                        message,
                        panel
                    ).catch(error => {
                        this.#logPostFailure(
                            error
                        );
                    });
                }),
                panel.onDispose(() => {
                    if (this.panel === panel) {
                        this.#releasePanel(false);
                    }
                }),
                this.gameSession.subscribe(
                    state => {
                        this.#postStateUpdate(
                            panel,
                            state
                        );
                    }
                ),
                this.configuration.subscribe(
                    snapshot => {
                        this.#postConfigurationUpdate(
                            panel,
                            snapshot
                        );
                    }
                )
            ];

            return applicationSuccess({
                panel,
                sessionId: this.sessionId,
                reused: false
            });
        } catch (error) {
            this.#releasePanel(true);
            return this.#presentFailure(error);
        }
    }

    async handleMessage(rawMessage, panel = this.panel) {
        if (!panel || panel !== this.panel) {
            return applicationSuccess({
                ignored: true,
                reason: "stale-panel"
            });
        }

        let message;

        try {
            message = parseBrokerWebviewMessage(
                rawMessage
            );
        } catch (error) {
            await this.#postError(
                panel,
                error,
                null,
                null
            );

            return applicationFailure(error);
        }

        const denied = this.capabilities.check(WorkspaceCapability.USE_BROKER);
        if (denied) { return this.#denyRequest(panel, message, denied); }

        let requestLease;

        try {
            requestLease =
                this.requestGuard.begin(message);
        } catch (error) {
            await this.#postError(
                panel,
                error,
                message.requestId,
                message.type,
                error?.code ??
                    "BROKER95_PROTOCOL_REQUEST_REJECTED",
                error?.publicMessage ??
                    "La solicitud de BROKER.95 fue rechazada."
            );

            return applicationFailure(error);
        }

        try {
            if (
                message.type ===
                    BrokerWebviewMessageType.READY ||
                message.type ===
                    BrokerWebviewMessageType.REQUEST_STATE
            ) {
                if (
                    message.type ===
                    BrokerWebviewMessageType.READY
                ) {
                    this.#recordWebviewReady();
                }

                return await this.#postReady(
                    panel,
                    message.requestId
                );
            }

            if (this.cipherMessages.handles(message.type)) {
                return await this.cipherMessages.handle(panel, message);
            }

            if (this.gameMessages.handles(message.type)) {
                return await this.gameMessages.handle(panel, message);
            }

            return await this.#operationUnavailable(
                panel,
                message
            );
        } finally {
            requestLease.release();
        }
    }

    dispose() {
        if (this.disposed) {
            return;
        }

        this.disposed = true;
        this.#releasePanel(true);
    }

    async #postReady(panel, requestId) {
        try {
            await this.initialize();

            if (panel !== this.panel) {
                return applicationSuccess({
                    ignored: true,
                    reason: "stale-panel"
                });
            }

            const configuration =
                this.configuration.getSnapshot();
            const message =
                createBrokerHostMessage({
                    type:
                        BrokerHostMessageType.READY,
                    requestId,
                    payload: {
                        sessionId:
                            this.sessionId,
                        state:
                            this.gameSession
                                .getState(),
                        settings:
                            configuration.settings,
                        llmStatus:
                            configuration.llmStatus
                    }
                }, {
                    catalogs:
                        this.learningCatalogs
                });

            const posted = await panel.postMessage(message);
            if (panel !== this.panel || posted === false) {
                return applicationSuccess({ ignored: true, reason: "stale-panel" });
            }
            this.webviewReady = true;

            return applicationSuccess({
                message,
                sessionId: this.sessionId
            });
        } catch (error) {
            if (panel === this.panel) { this.webviewReady = false; }
            await this.#postError(
                panel,
                error,
                requestId,
                BrokerWebviewMessageType.READY,
                "BROKER95_INITIALIZATION_FAILED",
                "No fue posible iniciar BROKER.95."
            );

            return applicationFailure(error);
        }
    }

    #recordWebviewReady() {
        if (
            this.performanceMonitor == null ||
            this.webviewOpenedAt == null
        ) {
            return false;
        }

        const duration = Math.max(
            0,
            this.performanceMonitor.now() -
                this.webviewOpenedAt
        );

        this.webviewOpenedAt = null;
        return this.performanceMonitor.record(
            "webview.broker95.ready",
            duration
        );
    }

    #postStateUpdate(panel, state) {
        if (
            !this.webviewReady ||
            panel !== this.panel
        ) {
            return false;
        }

        this.#postEvent(
            panel,
            createBrokerHostMessage({
                type:
                    BrokerHostMessageType
                        .STATE_UPDATED,
                payload: {
                    state,
                    reason: "game/state-changed"
                }
            }, {
                catalogs:
                    this.learningCatalogs
            })
        );

        return true;
    }

    #postConfigurationUpdate(
        panel,
        snapshot
    ) {
        if (
            !this.webviewReady ||
            panel !== this.panel ||
            this.cipherMessages.mutating
        ) {
            return false;
        }

        this.#postEvent(
            panel,
            createBrokerHostMessage({
                type:
                    BrokerHostMessageType
                        .SETTINGS_UPDATED,
                payload: {
                    settings: snapshot.settings
                }
            })
        );
        this.#postEvent(
            panel,
            createBrokerHostMessage({
                type:
                    BrokerHostMessageType
                        .LLM_STATUS,
                payload: {
                    llmStatus:
                        snapshot.llmStatus
                }
            })
        );

        return true;
    }

    async #operationUnavailable(panel, message) {
        const error = new Error(
            `BROKER.95 operation is not implemented in this block: ${message.type}.`
        );

        await this.#postError(
            panel,
            error,
            message.requestId,
            message.type,
            "BROKER95_OPERATION_NOT_AVAILABLE",
            "Esta operación de BROKER.95 todavía no está disponible."
        );

        return applicationFailure(error);
    }

    async #denyRequest(panel, message, error) {
        await this.#postError(panel, error, message.requestId, message.type);
        return applicationFailure(error);
    }

    #postEvent(panel, message) {
        try {
            const result =
                panel.postMessage(message);

            if (
                result != null &&
                typeof result.then ===
                    "function"
            ) {
                void Promise.resolve(result)
                    .catch(error => {
                        this.#logPostFailure(
                            error
                        );
                    });
            }
        } catch (error) {
            this.#logPostFailure(error);
        }
    }

    #logPostFailure(error) {
        try {
            this.developerLogger.error?.(
                "BROKER.95 Webview event delivery failed.",
                error
            );
        } catch {
            // La entrega asíncrona no altera el estado del Host.
        }
    }

    async #postError(
        panel,
        error,
        requestId,
        requestType,
        code = null,
        publicMessage = null
    ) {
        try {
            this.developerLogger.error?.(
                "BROKER.95 Webview command failed.",
                {
                    name:
                        error?.name ??
                        "Error",
                    code:
                        error?.code ??
                        "BROKER95_UNKNOWN_ERROR"
                }
            );
        } catch {
            // El registro no debe impedir una respuesta controlada.
        }

        if (!panel || panel !== this.panel) {
            return false;
        }

        const message = createBrokerHostMessage({
            type: BrokerHostMessageType.ERROR,
            requestId,
            payload: {
                code:
                    code ??
                    error?.code ??
                    "BROKER95_PROTOCOL_MESSAGE_INVALID",
                message:
                    publicMessage ??
                    error?.publicMessage ??
                    "BROKER.95 recibió un mensaje no válido.",
                recoverable: true,
                requestType
            }
        });

        try {
            return await panel.postMessage(
                message
            );
        } catch (postError) {
            this.#logPostFailure(postError);
            return false;
        }
    }

    #releasePanel(disposePanel) {
        const panel = this.panel;

        this.gameMessages.cancelPanel(panel);
        this.cipherMessages.cancelPanel(panel);

        this.panel = null;
        this.extensionContext = null;
        this.sessionId = null;
        this.webviewReady = false;
        this.webviewOpenedAt = null;
        this.requestGuard.reset();

        for (
            const resource
            of this.panelResources
        ) {
            resource?.dispose?.();
        }

        this.panelResources = [];

        if (disposePanel) {
            panel?.dispose?.();
        }
    }

    #presentFailure(error) {
        const result = applicationFailure(error);

        this.presenter.present(result);
        return result;
    }
}

function defaultSessionId() {
    return `broker95:${randomUUID()}`;
}

function normalizeSessionId(value) {
    const selected = String(value ?? "");

    if (
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u
            .test(selected)
    ) {
        throw new Error(
            "Invalid BROKER.95 Webview session ID."
        );
    }

    return selected;
}
