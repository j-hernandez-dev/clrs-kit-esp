import { requirePort } from "../../src/api/shared/application.js";
import {
    BrokerGameSession,
    BrokerEconomyService,
    BrokerConversationSession,
    createBrokerConversationSummaryView,
    BrokerConversationService,
    brokerLearningRouteCatalogs,
    BrokerContractCycleService,
    BrokerContractService,
    BrokerLearningContractService,
    BrokerClrsDocumentCaptureService,
    BrokerClrsTestProcessRunner,
    BrokerStaticEvidenceService,
    BrokerSubmissionAskService,
    BrokerSubmissionEvaluationService,
    BrokerSubmissionPushService,
    BrokerSubmissionReviewService,
    BrokerTestExecutionService
} from "../../src/api/host/broker95.js";
import { VSCodeBrokerHost } from "../adapters/VSCodeBrokerHost.js";
import { VSCodeBrokerDocumentHost } from "../adapters/VSCodeBrokerDocumentHost.js";
import { VSCodeGlobalStateBrokerGameRepository } from "../adapters/VSCodeGlobalStateBrokerGameRepository.js";
import { VSCodeGlobalStateBrokerConversationRepository } from "../adapters/VSCodeGlobalStateBrokerConversationRepository.js";
import { BrokerCLRSTestIntegration } from "../testing/index.js";
import { registerBrokerCommands } from "../commands/BrokerCommands.js";
import { loadWebviewHtml } from "../commands/webview/WebViewContent.js";
import { BrokerCommandController } from "../controllers/BrokerCommandController.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { createBrokerProviders } from "./createBrokerProviders.js";

export function createBrokerCapability(host, { compilationService, documentAnalysisService, storage, testing }, options) {
    const { vscode, context, config, capabilities, presenter, developerLogger, performanceMonitor } = host;
    const lifecycle = host.createScope();
    const brokerLearningCatalogs = options.brokerLearningCatalogs ?? brokerLearningRouteCatalogs;
    const { executor: clrsTestExecutor, runtimePreparation: testRuntimePreparation,
        processRunner: clrsTestProcessRunner } = testing;

    const brokerGameRepository =
        options.brokerGameRepository ??
        new VSCodeGlobalStateBrokerGameRepository(
            storage.globalState
        );
    const brokerGameSession =
        options.brokerGameSession ??
        new BrokerGameSession({
            repository:
                brokerGameRepository,
            developerLogger,
            catalogs:
                brokerLearningCatalogs
        });

    requirePort(
        brokerGameSession,
        "brokerGameSession",
        [
            "initialize",
            "getState",
            "getLoadResult",
            "transact",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(brokerGameSession);

    const {
        brokerConfigurationService, brokerConfiguration, brokerProviderRegistry,
        brokerLlmAvailability, brokerLlmPort, brokerLmStudioLocalService
    } = createBrokerProviders(host, lifecycle, storage, options);

    const brokerContractService =
        options.brokerContractService ??
        new BrokerContractService({
            gameSession: brokerGameSession,
            llm: brokerLlmPort,
            lmStudioLocalService:
                brokerLmStudioLocalService,
            availability: brokerLlmAvailability,
            random: options.brokerContractRandom,
            now: options.brokerContractClock,
            createRequestId:
                options.createBrokerContractRequestId
        });

    requirePort(
        brokerContractService,
        "brokerContractService",
        ["generate"]
    );
    const brokerLearningContractService =
        options.brokerLearningContractService ??
        new BrokerLearningContractService({
            gameSession: brokerGameSession,
            llm: brokerLlmPort,
            availability:
                brokerLlmAvailability,
            now:
                options.brokerContractClock,
            createRequestId:
                options
                    .createBrokerLearningContractRequestId,
            catalogs:
                brokerLearningCatalogs
        });

    requirePort(
        brokerLearningContractService,
        "brokerLearningContractService",
        ["obtain"]
    );
    const brokerContractCycle =
        options.brokerContractCycle ??
        new BrokerContractCycleService({
            gameSession: brokerGameSession,
            contractService:
                brokerContractService,
            now: options.brokerContractClock
        });

    requirePort(
        brokerContractCycle,
        "brokerContractCycle",
        ["canExecute", "execute"]
    );
    const brokerEconomy =
        options.brokerEconomy ??
        new BrokerEconomyService({
            gameSession: brokerGameSession
        });

    requirePort(
        brokerEconomy,
        "brokerEconomy",
        ["purchase"]
    );
    const brokerConversationRepository =
        options.brokerConversationRepository ??
        new VSCodeGlobalStateBrokerConversationRepository(
            storage.globalState
        );
    const brokerConversationSession =
        options.brokerConversationSession ??
        new BrokerConversationSession({
            repository:
                brokerConversationRepository,
            developerLogger
        });

    requirePort(
        brokerConversationSession,
        "brokerConversationSession",
        [
            "initialize",
            "getState",
            "getTurns",
            "getLlmMessages",
            "getSummary",
            "appendTurn",
            "clear",
            "subscribe",
            "dispose"
        ]
    );
    lifecycle.add(Object.freeze({
        dispose() {
            brokerConversationSession
                .dispose();
        }
    }));

    const brokerConversation =
        createBrokerConversationSummaryView(
            brokerConversationSession
        );
    const brokerConversationService =
        options.brokerConversationService ??
        new BrokerConversationService({
            gameSession: brokerGameSession,
            conversationSession:
                brokerConversationSession,
            llm: brokerLlmPort,
            availability:
                brokerLlmAvailability,
            createRequestId:
                options
                    .createBrokerConversationRequestId
        });

    requirePort(
        brokerConversationService,
        "brokerConversationService",
        ["chat"]
    );

    const brokerDocumentHost =
        options.brokerDocumentHost ??
        new VSCodeBrokerDocumentHost(vscode, {
            languageId: config.languageId
        });

    if (
        typeof brokerDocumentHost.dispose ===
            "function"
    ) {
        lifecycle.add(brokerDocumentHost);
    }

    const brokerClrsTestIntegration =
        options.brokerClrsTestIntegration ??
        new BrokerCLRSTestIntegration({
            gameSession: brokerGameSession,
            documentHost: brokerDocumentHost,
            executor: clrsTestExecutor
        });

    requirePort(
        brokerClrsTestIntegration,
        "brokerClrsTestIntegration",
        [
            "start",
            "getSnapshot",
            "subscribe",
            "execute",
            "prepareDebug",
            "dispose"
        ]
    );
    lifecycle.add(brokerClrsTestIntegration);
    const brokerStartup = {};
    const startupTasks = {
        game: () => brokerGameSession.initialize(),
        configuration: () => brokerConfigurationService.initialize(),
        conversation: async () => {
            const result = await brokerConversationSession.initialize();
            return Object.freeze({
                source: result.source,
                summary: brokerConversation.getSummary(),
                retentionApplied: result.retentionApplied,
                recoveryCode: result.recoveryCode
            });
        },
        tests: () => testing.attachExternalSource(brokerClrsTestIntegration)
    };
    const startBrokerWhenTrusted = () => {
        if (lifecycle.disposed || capabilities.check(WorkspaceCapability.USE_BROKER)) { return null; }
        for (const [name, start] of Object.entries(startupTasks)) {
            if (Object.hasOwn(brokerStartup, name)) { continue; }
            const ready = Promise.resolve().then(start);
            brokerStartup[name] = ready;
            void ready.catch(error => {
                if (name !== "tests") { delete brokerStartup[name]; } // El registro de Testing se realiza sólo una vez.
                try {
                    developerLogger.error?.(`BROKER.95 initialization failed (${name}).`, error);
                } catch {
                    // La inicialización de BROKER.95 nunca bloquea el editor.
                }
            });
        }
        return brokerStartup;
    };

    const brokerDocumentCapture =
        options.brokerDocumentCapture ??
        new BrokerClrsDocumentCaptureService({
            documentHost: brokerDocumentHost,
            documentAnalysisService,
            languageId: config.languageId,
            now: options.brokerDocumentCaptureClock
        });

    requirePort(
        brokerDocumentCapture,
        "brokerDocumentCapture",
        ["capture"]
    );
    const brokerStaticEvidence =
        options.brokerStaticEvidence ??
        new BrokerStaticEvidenceService({
            documentCapture: brokerDocumentCapture,
            documentAnalysisService
        });

    requirePort(
        brokerStaticEvidence,
        "brokerStaticEvidence",
        ["collect", "collectCapture"]
    );
    const brokerTestProcessRunner =
        options.brokerTestProcessRunner ??
        new BrokerClrsTestProcessRunner({
            runner: clrsTestProcessRunner
        });
    const brokerTestExecution =
        options.brokerTestExecution ??
        new BrokerTestExecutionService({
            runtimePreparation: testRuntimePreparation,
            gameSession: brokerGameSession,
            documentCapture: brokerDocumentCapture,
            documentAnalysisService,
            javaScriptGenerator:
                compilationService.generator,
            programRunner:
                brokerTestProcessRunner,
            now: options.brokerTestExecutionClock
        });

    requirePort(
        brokerTestExecution,
        "brokerTestExecution",
        [
            "executeActiveContract",
            "executeContract",
            "executeContractCapture"
        ]
    );
    const brokerSubmissionReview =
        options.brokerSubmissionReview ??
        new BrokerSubmissionReviewService({
            gameSession: brokerGameSession,
            availability:
                brokerLlmAvailability,
            llm: brokerLlmPort,
            documentCapture:
                brokerDocumentCapture,
            testExecution:
                brokerTestExecution,
            staticEvidence:
                brokerStaticEvidence,
            createRequestId:
                options
                    .createBrokerReviewRequestId,
            catalogs:
                brokerLearningCatalogs
        });

    requirePort(
        brokerSubmissionReview,
        "brokerSubmissionReview",
        ["review"]
    );
    const brokerSubmissionAsk =
        options.brokerSubmissionAsk ??
        new BrokerSubmissionAskService({
            gameSession: brokerGameSession,
            availability:
                brokerLlmAvailability,
            llm: brokerLlmPort,
            documentCapture:
                brokerDocumentCapture,
            testExecution:
                brokerTestExecution,
            staticEvidence:
                brokerStaticEvidence,
            createRequestId:
                options.createBrokerAskRequestId,
            catalogs:
                brokerLearningCatalogs
        });

    requirePort(
        brokerSubmissionAsk,
        "brokerSubmissionAsk",
        ["ask"]
    );
    const brokerSubmissionEvaluation =
        options.brokerSubmissionEvaluation ??
        new BrokerSubmissionEvaluationService({
            gameSession: brokerGameSession,
            availability:
                brokerLlmAvailability,
            llm: brokerLlmPort,
            documentCapture:
                brokerDocumentCapture,
            testExecution:
                brokerTestExecution,
            staticEvidence:
                brokerStaticEvidence,
            createRequestId:
                options
                    .createBrokerEvaluationRequestId,
            catalogs:
                brokerLearningCatalogs
        });

    requirePort(
        brokerSubmissionEvaluation,
        "brokerSubmissionEvaluation",
        ["evaluate", "evaluateCapture"]
    );
    const brokerSubmissionPush =
        options.brokerSubmissionPush ??
        new BrokerSubmissionPushService({
            gameSession: brokerGameSession,
            documentCapture:
                brokerDocumentCapture,
            evaluation:
                brokerSubmissionEvaluation,
            now: options.brokerSubmissionPushNow,
            catalogs:
                brokerLearningCatalogs
        });

    requirePort(
        brokerSubmissionPush,
        "brokerSubmissionPush",
        ["push"]
    );

    const brokerHtmlLoader =
        options.loadBrokerWebviewHtml ??
        (
            (webview, extensionUri, mode) =>
                loadWebviewHtml(
                    webview,
                    extensionUri,
                    vscode,
                    { mode, performanceMonitor }
                )
        );
    const brokerHost =
        options.brokerHost ??
        new VSCodeBrokerHost(
            vscode,
            brokerHtmlLoader,
            config
        );
    const brokerController =
        options.brokerController ??
        new BrokerCommandController({
            host: brokerHost,
            capabilities,
            presenter,
            gameSession:
                brokerGameSession,
            configuration:
                brokerLlmAvailability,
            configurationCommands:
                brokerConfigurationService,
            llm: brokerLlmPort,
            lmStudioLocalService: brokerLmStudioLocalService,
            contractCycle:
                brokerContractCycle,
            learningContractService:
                brokerLearningContractService,
            learningCatalogs:
                brokerLearningCatalogs,
            economy:
                brokerEconomy,
            submissionReview:
                brokerSubmissionReview,
            submissionAsk:
                brokerSubmissionAsk,
            submissionPush:
                brokerSubmissionPush,
            initialize: async () => {
                capabilities.require(WorkspaceCapability.USE_BROKER);
                const startup = startBrokerWhenTrusted();
                if (!startup) { return; }
                await Promise.all([
                    startup.game,
                    startup.configuration,
                    startup.conversation
                ]);
            },
            createSessionId:
                options
                    .createBrokerSessionId,
            developerLogger,
            performanceMonitor
        });

    lifecycle.add(brokerController);

    const brokerRegistration =
        registerBrokerCommands(
            context,
            {
                vscodeApi: vscode,
                controller:
                    brokerController,
                lifecycle
            }
        );

    if (typeof vscode.workspace.onDidGrantWorkspaceTrust === "function") {
        lifecycle.add(vscode.workspace.onDidGrantWorkspaceTrust(startBrokerWhenTrusted));
    }
    startBrokerWhenTrusted();

    return {
        state: Object.freeze({
            repository: brokerGameRepository,
            session: brokerGameSession,
            get ready() { return startBrokerWhenTrusted()?.game ?? Promise.resolve(null); },
            configuration: brokerConfiguration,
            providerRegistry: brokerProviderRegistry,
            lmStudioLocalService: brokerLmStudioLocalService,
            get configurationReady() { return startBrokerWhenTrusted()?.configuration ?? Promise.resolve(null); },
            conversation: brokerConversation,
            get conversationReady() { return startBrokerWhenTrusted()?.conversation ?? Promise.resolve(null); },
            conversationService: brokerConversationService,
            contractService: brokerContractService,
            contractCycle: brokerContractCycle,
            learningContractService: brokerLearningContractService,
            economy: brokerEconomy,
            documentCapture: brokerDocumentCapture,
            staticEvidence: brokerStaticEvidence,
            testExecution: brokerTestExecution,
            nativeTests: brokerClrsTestIntegration,
            submissionReview: brokerSubmissionReview,
            submissionAsk: brokerSubmissionAsk,
            submissionEvaluation: brokerSubmissionEvaluation,
            submissionPush: brokerSubmissionPush
        }),
        hosts: { broker: brokerHost, brokerDocument: brokerDocumentHost },
        controller: brokerController,
        registration: brokerRegistration
    };
}
