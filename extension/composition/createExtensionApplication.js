import { createHostEnvironment } from "./createHostEnvironment.js";
import { createCompilationServices, createExecutionCapability } from "./createExecutionCapability.js";
import { createLanguageCapability } from "./createLanguageCapability.js";
import { createRequirementsCapability } from "./createRequirementsCapability.js";
import { createTestingCapability } from "./createTestingCapability.js";
import { createVisualizationCapability } from "./createVisualizationCapability.js";
import { createOnboardingCapability } from "./createOnboardingCapability.js";
import { VSCodeSourceResolver } from "../adapters/VSCodeSourceResolver.js";

/**
 * Conecta las capacidades; cada una posee sus registros y recursos.
 *
 * Además de la API de VS Code y el contexto, `options` admite lo que una prueba no
 * puede usar de verdad: los archivos, las páginas de las vistas y los procesos.
 */
export function createExtensionApplication(options = {}) {
    const { host, subscriptions } = createHostEnvironment(options);
    const { config, lifecycle, presenter, performanceMonitor, developerLogger } = host;

    try {
        lifecycle.add(performanceMonitor);
        // El análisis y la generación leen los archivos incluidos igual: del
        // buffer abierto si lo hay, si no del disco.
        const sourceResolver = options.sourceResolver ?? new VSCodeSourceResolver({ vscodeApi: host.vscode });
        const compilation = createCompilationServices({ sourceResolver });
        const language = createLanguageCapability(host, { ...compilation, sourceResolver });
        const requirements = createRequirementsCapability(host, {
            sourceResolver,
            clrsDocumentResolver: language.clrsDocumentResolver
        });
        const execution = createExecutionCapability(host, {
            compilation,
            sourceResolver,
            clrsDocumentResolver: language.clrsDocumentResolver,
            costPresentation: language.costPresentation,
            // El panel se crea después, porque usa el depurador.
            debugTests: (filePath, options) => testing.debugFile(filePath, options)
        }, options);
        const testing = createTestingCapability(host, {
            compilationService: compilation.compilationService,
            testDebugger: execution.testDebugger,
            executionTraceService: execution.executionTraceService
        }, options);
        const visualization = createVisualizationCapability(host, {
            documentAnalysisService: language.documentAnalysisService,
            clrsDocumentResolver: language.clrsDocumentResolver,
            coverageStore: testing.coverageStore,
            resultStore: testing.resultStore,
            executionTraceService: execution.executionTraceService,
            executeDocument: execution.executeDocument,
            stopDocument: execution.stopDocument,
            sourceResolver
        }, options);
        const onboarding = createOnboardingCapability(host, { clrsDocumentResolver: language.clrsDocumentResolver });

        const application = Object.freeze({
            config,
            lifecycle,
            performance: performanceMonitor,
            compilationService: compilation.compilationService,
            ...language.services,
            executionTraceService: execution.executionTraceService,
            debugExecutionTraceService: execution.debugExecutionTraceService,
            testing: testing.publicView(),
            useCases: Object.freeze({
                generateJavaScript: compilation.generateJavaScriptUseCase
            }),
            presenter,
            viewState: language.viewState,
            hosts: Object.freeze({
                ...execution.hosts,
                ...visualization.hosts,
                ...requirements.hosts
            }),
            controllers: Object.freeze({
                ...execution.controllers,
                ...visualization.controllers,
                ...requirements.controllers
            }),
            providers: Object.freeze({ ...language.providers, ...requirements.providers, ...execution.providers }),
            registrations: Object.freeze({
                ...execution.registrations,
                ...visualization.registrations,
                ...language.registrations,
                ...requirements.registrations,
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
