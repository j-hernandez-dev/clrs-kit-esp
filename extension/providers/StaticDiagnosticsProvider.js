import {
    requireObject,
    requirePort
} from "../../src/api/shared/application.js";
import {
    formatDeveloperError
} from "../../src/api/shared/diagnostics.js";
import { isDocumentAnalysisCancelled } from "../../src/api/host/language.js";

const DIAGNOSTIC_SOURCE = "CLRS";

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
        this.derivedDiagnosticsService =
            options.derivedDiagnosticsService ==
                null
                ? null
                : requirePort(
                    options
                        .derivedDiagnosticsService,
                    "derivedDiagnosticsService",
                    ["diagnose"]
                );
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
        if (
            snapshot.ok !== true ||
            this.derivedDiagnosticsService ==
                null
        ) {
            return [];
        }

        return this
            .derivedDiagnosticsService
            .diagnose(snapshot);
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

export function createVSCodeDiagnostic(
    vscode,
    document,
    diagnostic
) {
    const item =
        new vscode.Diagnostic(
            createVSCodeRange(
                vscode,
                document,
                diagnostic.location
            ),
            diagnostic.message,
            getVSCodeSeverity(
                vscode,
                diagnostic.severity
            )
        );

    item.code = diagnostic.code;
    item.source = DIAGNOSTIC_SOURCE;

    return item;
}

export function createVSCodeRange(
    vscode,
    document,
    location
) {
    const lastLine =
        Math.max(
            (document.lineCount ?? 1) - 1,
            0
        );
    const startLine =
        clamp(
            (location?.startLine ?? 1) - 1,
            0,
            lastLine
        );
    const endLine =
        clamp(
            (location?.endLine ??
                location?.startLine ??
                1) - 1,
            startLine,
            lastLine
        );
    let startColumn =
        clamp(
            (location?.startColumn ?? 1) - 1,
            0,
            lineLength(document, startLine)
        );
    let endColumn =
        clamp(
            location?.endColumn ??
                location?.startColumn ??
                1,
            endLine === startLine
                ? startColumn
                : 0,
            lineLength(document, endLine)
        );

    if (
        startLine === endLine &&
        startColumn === endColumn
    ) {
        const length =
            lineLength(
                document,
                startLine
            );

        if (endColumn < length) {
            endColumn += 1;
        } else if (startColumn > 0) {
            startColumn -= 1;
        }
    }

    return new vscode.Range(
        startLine,
        startColumn,
        endLine,
        endColumn
    );
}

function getVSCodeSeverity(
    vscode,
    severity
) {
    switch (severity) {
        case "warning":
            return vscode
                .DiagnosticSeverity
                .Warning;
        case "information":
            return vscode
                .DiagnosticSeverity
                .Information;
        case "hint":
            return vscode
                .DiagnosticSeverity
                .Hint;
        default:
            return vscode
                .DiagnosticSeverity
                .Error;
    }
}

function lineLength(document, line) {
    return document.lineAt(line)
        .text.length;
}

function clamp(value, minimum, maximum) {
    const finiteValue =
        Number.isFinite(value)
            ? value
            : minimum;

    return Math.min(
        Math.max(
            finiteValue,
            minimum
        ),
        maximum
    );
}
