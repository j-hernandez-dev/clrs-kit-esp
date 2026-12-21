import {
    ApplicationError,
    applicationFailure,
    applicationSuccess,
    requirePort
} from "../../src/api/shared/application.js";
import { isDocumentAnalysisCancelled } from "../../src/api/host/language.js";

export class ComplexityReportController {

    constructor(options = {}) {
        this.host = requirePort(
            options.host,
            "complexityReportHost",
            [
                "getActiveDocument",
                "createPanel",
                "onDocumentChange",
                "schedule",
                "revealLocation"
            ]
        );
        this.presenter = requirePort(
            options.presenter,
            "notificationPresenter",
            ["present"]
        );
        this.documentAnalysisService =
            requirePort(
                options.documentAnalysisService,
                "documentAnalysisService",
                ["analyzeDocument"]
            );
        this.reportBuilder = requirePort(
            options.reportBuilder,
            "complexityReportBuilder",
            ["build"]
        );
        this.updateDelay =
            options.updateDelay ?? 180;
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
        this.panel = null;
        this.document = null;
        this.resources = [];
        this.pendingUpdate = null;
        this.pendingAnalysis = null;
        this.selectedFunctionId = null;
        this.publishedReport = null;
        this.webviewOpenedAt = null;
    }

    openReport(context, selection = null) {
        const document =
            this.host.getActiveDocument();

        if (!document) {
            if (this.panel && this.document) {
                this.panel.reveal();
                this.postReport();

                return applicationSuccess({
                    panel: this.panel,
                    document: this.document,
                    reused: true
                });
            }

            return this.presentFailure(
                ApplicationError
                    .noActiveDocument()
            );
        }

        this.selectedFunctionId =
            selection?.functionId ??
            this.selectedFunctionId;

        if (
            this.panel != null &&
            this.document?.documentUri ===
                document.documentUri
        ) {
            this.document?.adopt?.(document);
            this.panel.reveal();
            this.postReport();

            return applicationSuccess({
                panel: this.panel,
                document,
                reused: true
            });
        }

        this.disposePanel();

        const panel =
            this.host.createPanel(
                context,
                document
            );

        this.panel = panel;
        this.document = document;
        this.webviewOpenedAt =
            this.performanceMonitor?.now() ??
            null;
        this.resources.push(
            panel.onMessage(message =>
                this.handlePanelMessage(
                    message, panel
                )
            ),
            panel.onDispose(() => {
                if (this.panel === panel) {
                    this.panel = null;
                    this.document = null;
                    this.disposeResources();
                }
            }),
            this.host.onDocumentChange(
                document,
                () => {
                    if (this.panel === panel && this.document === document) { this.scheduleUpdate(); }
                }
            )
        );

        this.postReport();

        return applicationSuccess({
            panel,
            document,
            reused: false
        });
    }

    scheduleUpdate() {
        this.cancelPendingAnalysis();
        this.pendingUpdate?.dispose?.();
        this.pendingUpdate =
            this.host.schedule(() => {
                this.pendingUpdate = null;
                this.postReport();
            }, this.updateDelay);
    }

    postReport() {
        const panel = this.panel;
        const document = this.document;

        if (!panel || !document) {
            return false;
        }

        this.pendingUpdate?.dispose?.();
        this.pendingUpdate = null;
        this.cancelPendingAnalysis();
        const analysisDocument =
            document.getAnalysisDocument();
        if (analysisDocument.isClosed === true) { return false; }
        const requestedVersion =
            analysisDocument.version ?? null;
        const controller = new AbortController();
        this.pendingAnalysis = controller;

        const isCurrent = () => this.pendingAnalysis === controller &&
            !controller.signal.aborted && this.panel === panel && this.document === document &&
            analysisDocument.isClosed !== true && document.getAnalysisDocument() === analysisDocument &&
            (document.version ?? null) === requestedVersion;
        const finish = () => {
            if (this.pendingAnalysis === controller) { this.pendingAnalysis = null; }
        };
        const postError = error => {
            this.publishedReport = null;
            return panel.postMessage({ type: "report-error", documentVersion: requestedVersion, error: presentableError(error) });
        };
        const fail = error => {
            try {
                if (!isCurrent() || isDocumentAnalysisCancelled(error)) { return false; }
                this.developerLogger.error?.("Error building CLRS complexity report:", error);
                return postError(error);
            } finally {
                finish();
            }
        };
        const publish = snapshot => {
            try {
                if (!isCurrent() ||
                    (snapshot.version !== undefined && snapshot.version !== requestedVersion)) { return false; }
                const result = snapshot.getCostAnalysisResult();
                if (!isCurrent()) { return false; }
                if (!result.ok) { return postError(result.errors[0]); }

                const linked = snapshot.linked ?? null;
                const report = this.reportBuilder.build(result.value, {
                    ...document.metadata(),
                    ...(linked == null ? {} : {
                        rootSourceId: linked.rootId,
                        sourceName: sourceId => linked.sourceName(sourceId)
                    })
                });
                if (!isCurrent()) { return false; }
                const posted = panel.postMessage({
                    type: "complexity-report",
                    report,
                    selectedFunctionId: this.selectedFunctionId,
                    documentVersion: requestedVersion
                });
                if (posted === false) { return postError(new Error("El informe supera los límites de la vista.")); }
                this.publishedReport = { documentVersion: requestedVersion, functionIds: new Set(report.functions.map(item => item.id)) };
                return posted;
            } catch (error) {
                return fail(error);
            } finally {
                finish();
            }
        };

        try {
            const service = this.documentAnalysisService;
            return typeof service.analyzeDocumentAsync === "function"
                ? service.analyzeDocumentAsync(analysisDocument, { signal: controller.signal }).then(publish, fail)
                : publish(service.analyzeDocument(analysisDocument));
        } catch (error) {
            return fail(error);
        }
    }

    cancelPendingAnalysis() {
        const controller = this.pendingAnalysis;
        this.pendingAnalysis = null;
        controller?.abort();
    }

    async handlePanelMessage(message, panel) {
        const document = this.document;
        if (!document || panel == null || panel !== this.panel || document.getAnalysisDocument().isClosed === true) {
            return applicationSuccess({ ignored: true, reason: "stale-panel" });
        }
        if (message?.type === "ready") {
            this.recordWebviewReady();
            this.postReport();
            return applicationSuccess({
                ready: true
            });
        }

        if (this.publishedReport == null || message?.documentVersion !== (document.version ?? null) ||
            message?.documentVersion !== this.publishedReport.documentVersion) {
            return applicationSuccess({ ignored: true, reason: "stale-document" });
        }

        if (message?.type === "select-function") {
            if (!this.publishedReport.functionIds.has(message.functionId)) { return applicationSuccess({ ignored: true }); }
            this.selectedFunctionId = message.functionId;

            return applicationSuccess({
                selectedFunctionId:
                    this.selectedFunctionId
            });
        }

        if (message?.type === "navigate") {
            try {
                const navigated = await this.host.revealLocation(document, message.location);
                return applicationSuccess({ navigated });
            } catch (error) { return this.presentFailure(error); }
        }

        return applicationSuccess({
            ignored: true
        });
    }

    recordWebviewReady() {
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
            "webview.complexity-report.ready",
            duration
        );
    }

    dispose() {
        this.disposePanel();
    }

    disposePanel() {
        const panel = this.panel;

        this.panel = null;
        this.document = null;
        this.webviewOpenedAt = null;
        this.disposeResources();
        panel?.dispose?.();
    }

    disposeResources() {
        this.publishedReport = null;
        this.cancelPendingAnalysis();
        this.pendingUpdate?.dispose?.();
        this.pendingUpdate = null;

        for (const resource of this.resources) {
            resource?.dispose?.();
        }

        this.resources = [];
    }

    presentFailure(error) {
        const result =
            applicationFailure(error);

        this.presenter.present(result);
        return result;
    }
}

function presentableError(error) {
    return {
        code:
            error?.code ??
            "CLRS_COMPLEXITY_REPORT_FAILED",
        message:
            error?.publicMessage ??
            error?.message ??
            "No se pudo generar el informe de complejidad.",
        location:
            error?.location ?? null
    };
}
