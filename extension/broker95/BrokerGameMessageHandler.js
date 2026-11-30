import { applicationFailure, applicationSuccess, requirePort } from "../../src/api/shared/application.js";
import {
    BrokerHostMessageType, BrokerTerminalEntryKind, BrokerWebviewMessageType, createBrokerHostMessage
} from "../../src/api/shared/broker95-protocol.js";
import {
    BrokerGameMaintenance, BrokerTerminalCommandType, formatBrokerLearningContractCreated,
    formatBrokerSubmissionAsk, formatBrokerSubmissionPush, formatBrokerSubmissionReview,
    getBrokerLearningRouteProgress, parseBrokerTerminalInput
} from "../../src/api/host/broker95.js";
import { assertBrokerLlmAvailable } from "../../src/api/host/broker95-llm.js";

const GAME_REQUESTS = new Set([
    BrokerWebviewMessageType.SUBMIT_TERMINAL,
    BrokerWebviewMessageType.OBTAIN_LEARNING_CONTRACT,
    BrokerWebviewMessageType.PURCHASE_COUNTERMEASURE,
    BrokerWebviewMessageType.CLEAR_CATEGORY_HISTORY,
    BrokerWebviewMessageType.RESET_GAME_PROGRESS
]);

/** Traduce las intenciones del panel. No modifica directamente la partida. */
export class BrokerGameMessageHandler {
    constructor(options, transport) {
        this.transport = transport;
        this.gameSession = options.gameSession;
        this.configuration = options.configuration;
        this.catalogs = options.learningCatalogs;
        this.contractCycle = optionalPort(options.contractCycle, "brokerContractCycle", ["canExecute", "execute"]);
        this.learning = optionalPort(options.learningContractService, "brokerLearningContractService", ["obtain"]);
        this.economy = optionalPort(options.economy, "brokerEconomy", ["purchase"]);
        this.review = optionalPort(options.submissionReview, "brokerSubmissionReview", ["review"]);
        this.ask = optionalPort(options.submissionAsk, "brokerSubmissionAsk", ["ask"]);
        this.push = optionalPort(options.submissionPush, "brokerSubmissionPush", ["push"]);
        this.maintenance = typeof this.gameSession.transact === "function"
            ? new BrokerGameMaintenance(this.gameSession) : null;
        this.queue = Promise.resolve();
        this.active = new Map();
        this.entrySequence = 0;
        this.streamSequence = 0;
    }

    handles(type) {
        return GAME_REQUESTS.has(type);
    }

    handle(panel, message) {
        const { type, payload, requestId } = message;
        switch (type) {
            case BrokerWebviewMessageType.SUBMIT_TERMINAL:
                return this.#submitTerminal(panel, message);

            case BrokerWebviewMessageType.OBTAIN_LEARNING_CONTRACT:
                if (!this.learning) { return this.transport.unavailable(panel, message); }
                return this.#run(panel, message, {
                    operation: "learning-contract/obtain",
                    code: "BROKER95_LEARNING_CONTRACT_FAILED",
                    failure: "No fue posible obtener el contrato de aprendizaje.",
                    perform: () => this.learning.obtain({
                        requestId,
                        learningRouteId: payload.learningRouteId,
                        lessonId: payload.lessonId
                    }),
                    present: result => this.#presentLearningContract(panel, requestId, result)
                });

            case BrokerWebviewMessageType.PURCHASE_COUNTERMEASURE:
                if (!this.economy) { return this.transport.unavailable(panel, message); }
                return this.#run(panel, message, {
                    operation: "economy/purchase-countermeasure",
                    code: "BROKER95_COUNTERMEASURE_PURCHASE_FAILED",
                    failure: "No fue posible aplicar la contramedida.",
                    perform: () => this.economy.purchase(payload.countermeasureId, { requestId }),
                    present: async result => ({
                        operation: result.operation,
                        countermeasure: result.countermeasure,
                        money: result.money,
                        alertLevel: result.alertLevel,
                        stateRevision: result.stateRevision,
                        entries: await this.#append(panel, requestId, result.messages)
                    })
                });

            default:
                return this.#executeMaintenance(panel, message);
        }
    }

    cancelPanel(panel) {
        for (const [controller, owner] of this.active) {
            if (owner === panel) { controller.abort(); }
        }
    }

    async #submitTerminal(panel, message) {
        let command;
        try {
            command = parseBrokerTerminalInput(message.payload.input);
        } catch (error) {
            return this.#failure(panel, message, error,
                "BROKER95_TERMINAL_INPUT_INVALID", "La instrucción de terminal no es válida.");
        }

        if (command.requiresLlm) {
            try { assertBrokerLlmAvailable(this.configuration.getSnapshot().llmStatus); }
            catch (error) {
                return this.#failure(panel, message, error,
                    "BROKER95_LLM_PROVIDER_ERROR", "CIPHER no está disponible en este momento.");
            }
        }

        const submission = this.#submission(command, message.requestId);
        if (submission) { return this.#run(panel, message, submission); }
        if (!this.contractCycle?.canExecute(command)) { return this.transport.unavailable(panel, message); }

        return this.#run(panel, message, {
            operation: `terminal/${(command.option ?? "root").replace(/^-+/u, "")}`,
            code: "BROKER95_CONTRACT_CYCLE_FAILED",
            failure: "No fue posible completar la operación del contrato.",
            perform: () => this.contractCycle.execute(command, { requestId: message.requestId }),
            present: async result => ({
                operation: result.operation,
                entries: await this.#append(panel, message.requestId, result.messages)
            })
        });
    }

    #submission(command, requestId) {
        const options = signal => ({ requestId, documentSelector: command.documentSelector, signal });
        switch (command.type) {
            case BrokerTerminalCommandType.REVIEW_CODE:
                if (!this.review) { return null; }
                return {
                    operation: "submission/review", stream: "review",
                    code: "BROKER95_REVIEW_FAILED", failure: "No fue posible completar la revisión.",
                    perform: signal => this.review.review(options(signal)),
                    format: formatBrokerSubmissionReview,
                    select: result => ({ contractId: result.contractId, document: result.document, review: result.review })
                };

            case BrokerTerminalCommandType.ASK_CODE:
                if (!this.ask) { return null; }
                return {
                    operation: "submission/ask", stream: "ask",
                    code: "BROKER95_ASK_FAILED", failure: "No fue posible completar la consulta.",
                    perform: signal => this.ask.ask({ requestId, question: command.question, signal }),
                    format: formatBrokerSubmissionAsk,
                    select: result => ({ contract: result.contract, document: result.document, answer: result.answer })
                };

            case BrokerTerminalCommandType.PUSH_CODE:
                if (!this.push) { return null; }
                return {
                    operation: "submission/push", stream: "push",
                    code: "BROKER95_PUSH_FAILED", failure: "No fue posible completar la entrega definitiva.",
                    perform: signal => this.push.push(options(signal)),
                    format: formatBrokerSubmissionPush,
                    select: result => ({
                        contract: result.contract, document: result.document, finalScore: result.finalScore,
                        dimensionScores: result.dimensionScores, settlement: result.settlement
                    })
                };

            default:
                return null;
        }
    }

    #executeMaintenance(panel, message) {
        if (!this.maintenance) { return this.transport.unavailable(panel, message); }
        const history = message.type === BrokerWebviewMessageType.CLEAR_CATEGORY_HISTORY;
        const operation = history ? "settings/clear-category-history" : "settings/reset-game-progress";
        return this.#run(panel, message, {
            operation,
            code: "BROKER95_SETTINGS_ACTION_FAILED",
            failure: history ? "No fue posible limpiar el historial de categorías." : "No fue posible borrar el progreso de la partida.",
            useFailureText: true,
            perform: () => history ? this.maintenance.clearCategoryHistory() : this.maintenance.resetProgress(),
            present: async state => ({
                operation, stateRevision: state?.revision ?? null,
                entries: await this.#append(panel, message.requestId, [{
                    kind: BrokerTerminalEntryKind.SYSTEM,
                    text: history
                        ? "Historial adaptativo de categorías limpiado. La partida, los contratos, el saldo y las estadísticas se conservaron."
                        : "Progreso de partida borrado. Contratos, saldo, alerta, estadísticas, perfil técnico y rutas de Aprendizaje se reiniciaron; el historial adaptativo de categorías se conservó."
                }])
            })
        });
    }

    #run(panel, message, spec) {
        const run = async () => {
            if (!this.transport.isCurrent(panel)) { return ignored(); }
            const denied = this.transport.checkAccess();
            if (denied) { return this.transport.deny(panel, message, denied); }

            const controller = spec.stream ? new AbortController() : null;
            if (controller) { this.active.set(controller, panel); }
            this.#status(panel, "busy", spec.operation);
            try {
                const value = await spec.perform(controller?.signal);
                if (!this.transport.isCurrent(panel)) { return ignored(); }
                if (!spec.stream) { return applicationSuccess(await spec.present(value)); }

                await panel.postMessage(createBrokerHostMessage({
                    type: BrokerHostMessageType.CIPHER_STREAM,
                    requestId: message.requestId,
                    payload: {
                        streamId: `${spec.stream}:${++this.streamSequence}`,
                        phase: "end", text: spec.format(value)
                    }
                }));
                return applicationSuccess({ operation: spec.operation, ...spec.select(value) });
            } catch (error) {
                return await this.#failure(panel, message, error, spec.code, spec.failure, spec.useFailureText);
            } finally {
                if (controller) { this.active.delete(controller); }
                if (this.transport.isCurrent(panel)) { this.#status(panel, "idle", null); }
            }
        };
        const result = this.queue.then(run);
        this.queue = result.then(() => undefined, () => undefined);
        return result;
    }

    async #presentLearningContract(panel, requestId, result) {
        const { contract, lesson } = result;
        const state = this.gameSession.getState();
        const routeProgress = getBrokerLearningRouteProgress(state.learningProgress, contract.learningRouteId, { catalogs: this.catalogs });
        const response = createBrokerHostMessage({
            type: BrokerHostMessageType.LEARNING_CONTRACT_CREATED,
            requestId,
            payload: {
                learningRouteId: contract.learningRouteId,
                routeTitle: lesson.routeTitle,
                lessonId: lesson.lessonId,
                lessonOrder: lesson.lessonOrder,
                lessonTitle: lesson.lessonTitle,
                sectionId: lesson.sectionId,
                contractId: contract.id,
                title: contract.title,
                learningAttempt: contract.learningAttempt,
                repetition: routeProgress.lessonContractLinks[lesson.lessonId]?.repetition === true,
                state
            }
        }, { catalogs: this.catalogs });

        await panel.postMessage(response);
        const entries = await this.#append(panel, requestId, [{
            kind: BrokerTerminalEntryKind.CIPHER,
            text: formatBrokerLearningContractCreated(result)
        }]);
        return {
            operation: "learning-contract/obtain", contract, lesson,
            stateRevision: result.stateRevision, message: response, entries
        };
    }

    #status(panel, status, operation) {
        this.transport.emit(panel, createBrokerHostMessage({
            type: BrokerHostMessageType.OPERATION_STATUS,
            payload: { status, operation }
        }));
    }

    async #append(panel, requestId, messages) {
        if (!Array.isArray(messages)) { throw new TypeError("BROKER.95 operation returned invalid terminal messages."); }
        const entries = messages.map(message => {
            const order = ++this.entrySequence;
            return { id: `host-terminal:${order}`, kind: message.kind, text: message.text, createdOrder: order };
        });
        const response = createBrokerHostMessage({
            type: BrokerHostMessageType.TERMINAL_APPEND, requestId, payload: { entries }
        });

        if (this.transport.isCurrent(panel)) { await panel.postMessage(response); }
        return response.payload.entries;
    }

    async #failure(panel, message, error, code, failure, useFailureText = false) {
        await this.transport.error(panel, error, message.requestId, message.type,
            error?.code ?? code, useFailureText ? failure : error?.publicMessage ?? failure);
        return applicationFailure(error);
    }
}

function optionalPort(value, name, methods) {
    return value == null ? null : requirePort(value, name, methods);
}

function ignored() {
    return applicationSuccess({ ignored: true, reason: "stale-panel" });
}
