import {
    ApplicationError,
    applicationFailure,
    applicationSuccess,
    requirePort
} from "../../src/api/shared/application.js";
import { highlightFunctionSource, isDocumentAnalysisCancelled } from "../../src/api/host/language.js";
import { PdfExport } from "./PdfExport.js";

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
                "revealLocation",
                "savePdf"
            ]
        );
        this.presenter = requirePort(
            options.presenter,
            "notificationPresenter",
            ["present", "info"]
        );
        this.pdfExport = new PdfExport({
            capabilities: requirePort(
                options.capabilities,
                "workspaceCapabilities",
                ["check", "require"]
            ),
            presenter: this.presenter,
            failureMessage: "No se pudo generar el PDF del informe.",
            successMessage: "Informe exportado correctamente."
        });
        // Nombre y versión de la extensión, para el encabezado del PDF.
        this.product = options.product;
        this.documentAnalysisService =
            requirePort(
                options.documentAnalysisService,
                "documentAnalysisService",
                ["analyzeDocumentAsync"]
            );
        // El código de una función, para el PDF: el texto de su archivo y sus colores.
        this.sourceResolver = requirePort(options.sourceResolver, "sourceResolver", ["read"]);
        this.programReader = requirePort(options.programReader, "programReader", ["readWords"]);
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
        // El informe también presenta las funciones de los archivos incluidos.
        this.invalidations = this.documentAnalysisService.onDidInvalidate?.(uris => {
            if (uris.includes(this.document?.documentUri)) { this.scheduleUpdate(); }
        }) ?? null;
    }

    /** @param {{ functionId?: string|null, uri?: any }} [target] la función que se muestra y el documento del botón pulsado */
    openReport(context, { functionId = null, uri = null } = {}) {
        const document = this.host.getActiveDocument(uri);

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

        this.selectedFunctionId = functionId ?? this.selectedFunctionId;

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
            return panel.postMessage({ type: "report-error", documentVersion: requestedVersion, error: presentableError(error, document) });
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
                this.publishedReport = { documentVersion: requestedVersion, snapshot,
                    functions: new Map(report.functions.map(item => [item.id, item])) };
                return posted;
            } catch (error) {
                return fail(error);
            } finally {
                finish();
            }
        };

        return this.documentAnalysisService.analyzeDocumentAsync(analysisDocument, { signal: controller.signal }).then(publish, fail);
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

        if (message?.type === "pdf" || message?.type === "pdf-error") { return this.pdfExport.finish(message, panel); }

        if (this.publishedReport == null || message?.documentVersion !== (document.version ?? null) ||
            message?.documentVersion !== this.publishedReport.documentVersion) {
            return applicationSuccess({ ignored: true, reason: "stale-document" });
        }

        if (message?.type === "select-function") {
            if (!this.publishedReport.functions.has(message.functionId)) { return applicationSuccess({ ignored: true }); }
            this.selectedFunctionId = message.functionId;

            return applicationSuccess({
                selectedFunctionId:
                    this.selectedFunctionId
            });
        }

        if (message?.type === "request-export-pdf") { return this.exportPdf(message.functionId, panel, document); }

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

    /**
     * Pide a la vista el PDF de una función. El Host aporta lo que la vista no
     * tiene: el código de la función y los datos de la extensión.
     */
    async exportPdf(functionId, panel, document) {
        const denied = this.pdfExport.checkPermission();
        if (denied) { return denied; }

        const report = this.publishedReport;
        const item = report.functions.get(functionId);
        if (!item) { return applicationSuccess({ ignored: true }); }

        const source = await this.readFunctionSource(report.snapshot, item.location);
        // El informe pudo cambiar mientras se leía.
        if (this.publishedReport !== report) { return applicationSuccess({ ignored: true, reason: "stale-document" }); }

        return this.pdfExport.request({
            panel,
            version: { documentVersion: report.documentVersion },
            content: {
                functionId,
                source,
                product: this.product
            },
            isCurrent: () => this.panel === panel && this.document === document,
            save: (pdf, isCurrent) => this.host.savePdf(pdf, { document, functionName: item.name, isCurrent })
        });
    }

    /** El código de una función, también si está en un archivo incluido. Sin él, null: el PDF se genera igual. */
    async readFunctionSource(snapshot, location) {
        const { linked } = snapshot;
        const { sourceId } = location ?? {};

        try {
            const sourceCode = linked == null || sourceId == null || sourceId === linked.rootId
                ? snapshot.sourceCode
                : this.sourceResolver.read(sourceId);

            return highlightFunctionSource(sourceCode, location, await this.programReader.readWords(sourceCode));
        } catch (error) {
            this.developerLogger.error?.("No se pudo leer el código de la función para el PDF.", error);

            return null;
        }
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
        this.invalidations?.dispose();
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
        this.pdfExport.cancel();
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

function presentableError(error, document) {
    return {
        code:
            error?.code ??
            "CLRS_COMPLEXITY_REPORT_FAILED",
        message:
            error?.publicMessage ??
            error?.message ??
            "No se pudo generar el informe de complejidad.",
        location: error?.location == null ? null : withoutOwnFile(error.location, document)
    };
}

/** El archivo sólo se nombra si no es el del informe. */
function withoutOwnFile(location, document) {
    const { sourceId, ...position } = location;

    return sourceId == null || document.isForeign?.(sourceId) === false ? position : location;
}
