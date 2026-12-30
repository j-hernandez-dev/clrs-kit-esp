import {
    requireObject,
    requirePort
} from "../../../src/api/shared/application.js";
import {
    formatDeveloperError
} from "../../../src/api/shared/diagnostics.js";
import { isDocumentAnalysisCancelled } from "../../../src/api/host/language.js";
import { createVSCodeDiagnostic } from "../../../extension/adapters/VSCodeDiagnostics.js";

/**
 * Adapta los diagnósticos neutrales del lenguaje a la API nativa de VS Code.
 */
export class CLRSStaticDiagnosticsProvider {

    constructor(options = {}) {
        this.vscode =
            requireObject(
                options.vscodeApi,
                "vscodeApi"
            );
        this.diagnosticsService =
            requirePort(
                options.diagnosticsService,
                "languageDiagnosticsService",
                ["diagnose"]
            );
        this.documentAnalysisService =
            options.documentAnalysisService == null
                ? null
                : requirePort(
                    options
                        .documentAnalysisService,
                    "documentAnalysisService",
                    [
                        "analyzeDocument",
                        "invalidateDocument"
                    ]
                );
        // Los que se deducen de un programa sin errores.
        this.derivedDiagnosticsServices =
            (options.derivedDiagnosticsServices ?? [])
                .map(service => requirePort(
                    service,
                    "derivedDiagnosticsService",
                    ["diagnose"]
                ));
        this.languageId =
            options.languageId;
        this.debounceMs =
            options.debounceMs ?? 300;
        this.developerLogger =
            options.developerLogger ??
            console;
        this.collection =
            this.vscode.languages
                .createDiagnosticCollection(
                    "clrs"
                );
        this.disposables = [];
        this.timers = new Map();
        this.requests = new Map();
        this.started = false;
        this.disposed = false;
    }

    start() {
        if (
            this.started ||
            this.disposed
        ) {
            return this;
        }

        const workspace =
            this.vscode.workspace;

        this.disposables.push(
            workspace
                .onDidOpenTextDocument(
                    document => {
                        void this.refresh(
                            document
                        );
                    }
                )
        );
        this.disposables.push(
            workspace
                .onDidChangeTextDocument(
                    event => {
                        this.schedule(
                            event.document
                        );
                    }
                )
        );
        this.disposables.push(
            workspace
                .onDidSaveTextDocument(
                    document => {
                        void this.refresh(
                            document
                        );
                    }
                )
        );
        this.disposables.push(
            workspace
                .onDidCloseTextDocument(
                    document => {
                        this.clear(document);
                    }
                )
        );

        // Un archivo incluido cambió: los documentos que lo usan se vuelven a
        // analizar para actualizar sus diagnósticos.
        const invalidations =
            this.documentAnalysisService?.onDidInvalidate?.(keys => {
                const pending = new Set(keys);

                for (const document of workspace.textDocuments ?? []) {
                    if (pending.has(document.uri.toString())) {
                        this.schedule(document);
                    }
                }
            });

        if (invalidations != null) {
            this.disposables.push(invalidations);
        }

        this.started = true;

        for (
            const document
            of workspace.textDocuments ?? []
        ) {
            void this.refresh(document);
        }

        return this;
    }

    schedule(document) {
        const request = this.beginRequest(document);
        if (!request) { return; }

        const timer = setTimeout(
            () => {
                if (this.timers.get(request.key) !== timer) { return; }
                this.timers.delete(request.key);
                void this.analyze(request);
            },
            this.debounceMs
        );

        this.timers.set(request.key, timer);
    }

    async refresh(document) {
        const request = this.beginRequest(document);
        return request ? this.analyze(request) : false;
    }

    async analyze(request) {
        const { document, version, controller: { signal } } = request;

        try {
            if (this.isStale(request)) { return false; }

            const service = this.documentAnalysisService;
            let languageDiagnostics;
            if (service) {
                const snapshot = typeof service.analyzeDocumentAsync === "function"
                    ? await service.analyzeDocumentAsync(document, { signal })
                    : service.analyzeDocument(document);
                if (this.isStale(request) ||
                    (snapshot.version !== undefined && snapshot.version !== version)) { return false; }
                languageDiagnostics = [...snapshot.diagnostics, ...this.deriveDiagnostics(snapshot)];
            } else {
                languageDiagnostics = await this.diagnosticsService.diagnose(document.getText());
            }

            if (this.isStale(request)) { return false; }
            const diagnostics =
                languageDiagnostics.map(
                    diagnostic =>
                        createVSCodeDiagnostic(
                            this.vscode,
                            document,
                            diagnostic
                        )
                );

            if (this.isStale(request)) { return false; }
            this.collection.set(
                document.uri,
                diagnostics
            );

            return true;
        } catch (error) {
            if (!this.isStale(request) && !isDocumentAnalysisCancelled(error)) {
                this.collection.delete(
                    document.uri
                );
                this.developerLogger.error(
                    formatDeveloperError(
                        error
                    )
                );
            }

            return false;
        }
    }

    clear(document) {
        if (this.disposed) { return; }
        const key =
            document.uri.toString();
        const request = this.requests.get(key);
        if (request && request.document !== document) { return; }
        this.requests.delete(key);
        request?.controller.abort();
        this.cancelTimer(key);
        this.documentAnalysisService
            ?.invalidateDocument(
                document
            );
        this.collection.delete(
            document.uri
        );
    }

    deriveDiagnostics(snapshot) {
        return snapshot.ok === true
            ? this.derivedDiagnosticsServices
                .flatMap(service => service.diagnose(snapshot))
            : [];
    }

    isSupported(document) {
        return (
            document != null &&
            document.languageId ===
                this.languageId
        );
    }

    isStale(request) {
        const { document, key, version, controller } = request;
        return (
            this.disposed ||
            controller.signal.aborted ||
            document.isClosed === true ||
            this.requests.get(key) !==
                request ||
            (document.version ?? null) !== version
        );
    }

    beginRequest(document) {
        if (this.disposed || !this.isSupported(document) || document.isClosed === true ||
            this.documentAnalysisService?.observeDocument?.(document) === false) { return null; }

        const key = document.uri.toString();
        const previous = this.requests.get(key);
        const request = { key, document, version: document.version ?? null, controller: new AbortController() };
        this.requests.set(key, request);
        previous?.controller.abort();
        this.cancelTimer(key);
        return request;
    }

    cancelTimer(key) {
        const timer =
            this.timers.get(key);

        if (timer != null) {
            clearTimeout(timer);
            this.timers.delete(key);
        }
    }

    dispose() {
        if (this.disposed) {
            return;
        }

        this.disposed = true;

        for (const timer of this.timers.values()) {
            clearTimeout(timer);
        }

        this.timers.clear();
        for (const request of this.requests.values()) {
            request.controller.abort();
        }
        this.requests.clear();

        for (
            const disposable
            of this.disposables.reverse()
        ) {
            disposable.dispose();
        }

        this.disposables = [];
        this.collection.clear();
        this.collection.dispose();
    }
}
