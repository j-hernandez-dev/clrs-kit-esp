import { createHostEnvironment } from "./createHostEnvironment.js";
import { createCompilationServices, createExecutionCapability } from "./createExecutionCapability.js";
import { createLanguageCapability } from "./createLanguageCapability.js";
import { createTestingCapability } from "./createTestingCapability.js";
import { createVisualizationCapability } from "./createVisualizationCapability.js";
import { createBrokerCapability } from "./createBrokerCapability.js";
import { createOnboardingCapability } from "./createOnboardingCapability.js";

/** Conecta las capacidades; cada una posee sus registros y recursos. */
export function createExtensionApplication(options = {}) {
    const { host, subscriptions, brokerStorage } = createHostEnvironment(options);
    const { config, lifecycle, presenter, performanceMonitor, developerLogger } = host;

    try {
        lifecycle.add(performanceMonitor);
        const compilation = createCompilationServices(options);
        const language = createLanguageCapability(host, compilation, options);
        const execution = createExecutionCapability(host, {
            compilation,
            clrsDocumentResolver: language.clrsDocumentResolver,
            costPresentation: language.costPresentation
        }, options);
        const testing = createTestingCapability(host, {
            compilationService: compilation.compilationService,
            documentAnalysisService: language.documentAnalysisService,
            debugExecutionTraceService: execution.debugExecutionTraceService
        }, options);
        const visualization = createVisualizationCapability(host, {
            documentAnalysisService: language.documentAnalysisService,
            clrsDocumentResolver: language.clrsDocumentResolver,
            coverageStore: testing.coverageStore,
            executionTraceService: execution.executionTraceService,
            executeDocument: execution.executeDocument,
            stopDocument: execution.stopDocument
        }, options);
        const broker = createBrokerCapability(host, {
            compilationService: compilation.compilationService,
            documentAnalysisService: language.documentAnalysisService,
            storage: brokerStorage,
            testing: {
                executor: testing.executor,
                processRunner: testing.processRunner,
                runtimePreparation: testing.runtimePreparation,
                attachExternalSource: testing.attachExternalSource
            }
        }, options);
        const onboarding = createOnboardingCapability(host);

        const application = Object.freeze({
            config,
            lifecycle,
            performance: performanceMonitor,
            compilationService: compilation.compilationService,
            ...language.services,
            executionTraceService: execution.executionTraceService,
            debugExecutionTraceService: execution.debugExecutionTraceService,
            testing: testing.publicView(broker.state.nativeTests),
            broker95: broker.state,
            useCases: Object.freeze({
                generateJavaScript: compilation.generateJavaScriptUseCase,
                analyzeCost: compilation.analyzeCostUseCase
            }),
            presenter,
            viewState: language.viewState,
            hosts: Object.freeze({
                ...execution.hosts,
                ...visualization.hosts,
                ...broker.hosts
            }),
            controllers: Object.freeze({
                ...execution.controllers,
                ...visualization.controllers,
                broker: broker.controller
            }),
            providers: Object.freeze({ ...language.providers, ...execution.providers }),
            registrations: Object.freeze({
                ...execution.registrations,
                ...visualization.registrations,
                broker: broker.registration,
                ...language.registrations,
                ...onboarding
            }),
            dispose() {
                lifecycle.dispose();
            }
        });

        subscriptions.push(application);
        return application;
    } catch (error) {
        try {
            lifecycle.dispose();
        } catch (cleanupError) {
            // Una limpieza fallida no sustituye el error de activación.
            try { developerLogger.error?.("CLRS activation rollback failed.", cleanupError); }
            catch { /* El logger tampoco debe ocultar el fallo inicial. */ }
        }
        throw error;
    }
}
