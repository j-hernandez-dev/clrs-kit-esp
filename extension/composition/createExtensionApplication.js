import { createHostEnvironment } from "./createHostEnvironment.js";
import { createExecutionCapability } from "./createExecutionCapability.js";
import { createLanguageCapability } from "./createLanguageCapability.js";
import { createRequirementsCapability } from "./createRequirementsCapability.js";
import { createSdk } from "./createSdk.js";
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
    const { config, lifecycle, presenter, developerLogger } = host;

    try {
        // Los archivos incluidos, tal como se ven: del editor si están abiertos, si no
        // del disco.
        const sourceResolver = options.sourceResolver ?? new VSCodeSourceResolver({ vscodeApi: host.vscode });
        const sdk = createSdk(host);
        const language = createLanguageCapability(host, { sdk });
        const requirements = createRequirementsCapability(host, {
            sourceResolver,
            clrsDocumentResolver: language.clrsDocumentResolver,
            languageServer: language.server,
            programReader: language.programReader
        });
        const execution = createExecutionCapability(host, {
            sdk,
            clrsDocumentResolver: language.clrsDocumentResolver,
            costPresentation: language.costPresentation,
            // El panel se crea después, porque usa el depurador.
            debugTests: (filePath, options) => testing.debugFile(filePath, options)
        });
        const testing = createTestingCapability(host, {
            sdk,
            languageServer: language.server,
            languageReady: language.ready,
            executionTraceService: execution.executionTraceService
        });
        const visualization = createVisualizationCapability(host, {
            sdk,
            documentAnalysisService: language.documentAnalysisService,
            programReader: language.programReader,
            clrsDocumentResolver: language.clrsDocumentResolver,
            coverageStore: testing.coverageStore,
            resultStore: testing.resultStore,
            executionTraceService: execution.executionTraceService,
            executeDocument: execution.executeDocument,
            stopDocument: execution.stopDocument,
            sourceResolver
        }, options);
        const onboarding = createOnboardingCapability(host, { sdk, clrsDocumentResolver: language.clrsDocumentResolver });

        const application = Object.freeze({
            config,
            lifecycle,
            documentAnalysisService: language.documentAnalysisService,
            languageServer: language.server,
            languageReady: language.ready,
            executionTraceService: execution.executionTraceService,
            testing: testing.publicView(),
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
