import { randomUUID } from "node:crypto";
import {
    ApplicationError,
    applicationFailure,
    applicationSuccess,
    requirePort
} from "../../src/api/shared/application.js";
import {
    getPublicMessage
} from "../../src/api/shared/diagnostics.js";
import { isDocumentAnalysisCancelled } from "../../src/api/host/language.js";
import {
    DiagramEditingError,
    DiagramDocumentProjection,
    DiagramSourceEditService
} from "../../src/api/host/visualization.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { MAX_DIAGRAM_SOURCE_UNITS } from "../../src/api/shared/webview.js";
import { assertStandaloneDiagramSvg } from "../security/StandaloneDiagramSvg.js";

const SVG_EXPORT_TIMEOUT_MS = 30_000;

export class DiagramCommandController {

    constructor(options) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check", "require"]);
        this.host = requirePort(
            options.host,
            "diagramHost",
            [
                "getActiveDocument",
                "createPanel",
                "schedule",
                "onDocumentChange",
                "onSelectionChange",
                "revealLocation",
                "saveDocument",
                "saveSvg"
            ]
        );
        this.presenter = requirePort(
            options.presenter,
            "notificationPresenter",
            ["present", "info"]
        );
        this.executionTraceService =
            requirePort(
                options.executionTraceService,
                "executionTraceService",
                [
                    "getSnapshot",
                    "subscribe"
                ]
            );
        this.testCoverageStore =
            options.testCoverageStore == null
                ? null
                : requirePort(
                    options.testCoverageStore,
                    "testCoverageStore",
                    ["getSnapshot", "subscribe"]
                );
        this.projection = options.projection ?? new DiagramDocumentProjection({
            documentAnalysisService: options.documentAnalysisService,
            performanceMonitor: options.performanceMonitor
        });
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
        this.editingService =
            options.editingService ??
            new DiagramSourceEditService();
        this.initialSourceDelay =
            options.initialSourceDelay;
        this.executeDocument =
            typeof options.executeDocument ===
                "function"
                ? options.executeDocument
                : null;
        this.stopDocument =
            typeof options.stopDocument ===
                "function"
                ? options.stopDocument
                : null;

        if (
            !Number.isFinite(
                this.initialSourceDelay
            ) ||
            this.initialSourceDelay < 0
        ) {
            throw ApplicationError
                .configuration(
                    "initialSourceDelay",
                    "un número mayor o igual que cero"
                );
        }

        this.panel = null;
        this.document = null;
        this.panelContext = null;
        this.exportTicket = null;
        this.savingSvg = false;
        this.editInFlight = null;
        this.panelResources = [];
        this.pendingExecutionSteps = [];
        this.executionFlushTimer = null;
        this.webviewOpenedAt = null;
        this.traceResource =
            this.executionTraceService
                .subscribe(event => {
                    this.forwardExecutionEvent(
                        event
                    );
                });
        this.coverageResource =
            this.testCoverageStore
                ?.subscribe(() => {
                    this.forwardTestCoverage();
                }) ?? null;
    }

    async toggleDiagram(context) {
        const document =
            this.host.getActiveDocument();

        if (!document) {
            if (this.panel && this.document) {
                this.panel.reveal();
                this.postInitialState(
                    this.panel,
                    this.document
                );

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

        if (
            this.panel &&
            sameDiagramDocument(
                this.document,
                document
            )
        ) {
            this.document?.adopt?.(document);
            this.panel.reveal();
            this.postInitialState(
                this.panel,
                this.document
            );

            return applicationSuccess({
                panel: this.panel,
                document: this.document,
                reused: true
            });
        }

        return this.openDiagram(
            context,
            document
        );
    }

    openDiagram(context, document) {
        this.disposePanel();

        const panel =
            this.host.createPanel(
                context,
                document
            );

        this.panel = panel;
        this.document = document;
        this.panelContext = context;
        this.webviewOpenedAt =
            this.performanceMonitor?.now() ??
            null;

        this.panelResources.push(
            panel.onMessage(
                message =>
                    this.handlePanelMessage(
                        message,
                        panel
                    )
            ),
            this.host.schedule(
                () => {
                    this.postInitialState(
                        panel,
                        document
                    );
                },
                this.initialSourceDelay
            ),
            this.host.onDocumentChange(
                document,
                () => {
                    this.postDiagramModel(
                        panel,
                        document
                    );
                    this.postExecutionTrace(
                        panel,
                        document
                    );
                    this.postTestCoverage(
                        panel,
                        document
                    );
                }
            ),
            this.host.onSelectionChange(
                document,
                () =>
                    this.postSelection(
                        panel,
                        document
                    )
            )
        );

        this.panelResources.push(
            panel.onDispose(() => {
                if (this.panel === panel) {
                    this.panel = null;
                    this.document = null;
                    this.panelContext = null;
                    this.disposePanelResources();
                }
            })
        );

        return applicationSuccess({
            panel,
            document,
            reused: false
        });
    }

    async exportSvg() {
        const denied = this.capabilities.check(WorkspaceCapability.WRITE_FILES);
        if (denied) { return this.presentFailure(denied); }

        const panel = this.panel;
        const document = this.document;
        if (!panel || !document || document.document?.isClosed === true) {
            return this.presentFailure(
                ApplicationError
                    .invalidRequest(
                        "No hay ningún diagrama abierto."
                    )
            );
        }

        if (this.savingSvg || (this.exportTicket && this.exportTicket.expiresAt > Date.now())) {
            return applicationSuccess({ requested: false });
        }
        const ticket = {
            panel, document, documentVersion: document.version ?? null, requestId: randomUUID(),
            expiresAt: Date.now() + SVG_EXPORT_TIMEOUT_MS
        };
        this.exportTicket = ticket;
        let posted;
        try {
            posted = await panel.postMessage({ type: "export-svg", requestId: ticket.requestId, documentVersion: ticket.documentVersion });
        } catch (error) {
            if (this.exportTicket === ticket) { this.exportTicket = null; }
            return this.presentFailure(error, "Error al exportar");
        }
        if (posted === false && this.exportTicket === ticket) { this.exportTicket = null; }

        return applicationSuccess({
            requested: posted !== false
        });
    }

    async handlePanelMessage(
        message,
        panel
    ) {
        const document = this.document;
        if (!document || panel == null || panel !== this.panel || document.document?.isClosed === true) {
            return applicationSuccess({ ignored: true, reason: "stale-panel" });
        }

        if (message?.type === "webview-ready") {
            this.recordWebviewReady();

            this.postInitialState(
                panel,
                this.document
            );

            return applicationSuccess({
                ready: true
            });
        }

        if (message?.type === "diagram-edit") { return this.handleDiagramEdit(message, panel); }
        if (message?.type === "svg" || message?.type === "svg-error") { return this.finishSvgExport(message, panel, document); }
        if (message?.documentVersion !== (document.version ?? null)) {
            return applicationSuccess({ ignored: true, reason: "stale-document" });
        }
        const documentUri = document.documentUri;
        const rebindAfterSave = () => {
            if (this.panel === panel && this.document === document && document.documentUri !== documentUri) {
                // Guardar como crea otra identidad documental y otra secuencia de versiones.
                this.openDiagram(this.panelContext, document);
            }
        };
        if (message.type === "request-export-svg") { return this.exportSvg(); }

        if (message.type === "navigate") {
            try {
                const navigated =
                    await this.host
                        .revealLocation(
                            document,
                            message.location
                        );

                return applicationSuccess({
                    navigated
                });
            } catch (error) {
                return this.presentFailure(
                    error
                );
            }
        }

        if (message.type === "execute-document") {
            if (this.executeDocument == null) {
                return this.presentFailure(
                    ApplicationError
                        .invalidRequest(
                            "No hay un archivo CLRS enlazado al diagrama para ejecutar."
                        )
                );
            }

            try {
                this.capabilities.require(WorkspaceCapability.RUN_PROGRAM);
                const result = await this.executeDocument(
                    document, () => this.panel === panel && this.document === document && document.document?.isClosed !== true &&
                        (document.documentUri !== documentUri || (document.version ?? null) === message.documentVersion)
                );
                rebindAfterSave();
                return result;
            } catch (error) {
                return this.presentFailure(
                    error,
                    "Error al ejecutar"
                );
            }
        }

        if (message.type === "stop-document") {
            if (this.stopDocument == null) {
                return this.presentFailure(
                    ApplicationError
                        .invalidRequest(
                            "No hay una ejecución CLRS enlazada al diagrama para detener."
                        )
                );
            }

            try {
                return await this.stopDocument(document);
            } catch (error) {
                return this.presentFailure(
                    error,
                    "Error al detener la ejecución"
                );
            }
        }

        if (message.type === "save-document") {
            try {
                this.capabilities.require(WorkspaceCapability.WRITE_FILES);
                const saved =
                    await this.host
                        .saveDocument(
                            document
                        );

                if (saved) {
                    rebindAfterSave();
                    this.presenter.info(
                        "Archivo CLRS guardado."
                    );
                }

                return applicationSuccess({
                    saved
                });
            } catch (error) {
                return this.presentFailure(
                    error,
                    "Error al guardar"
                );
            }
        }

        return applicationSuccess({ ignored: true });
    }

    async finishSvgExport(message, panel, document) {
        const ticket = this.exportTicket;
        if (!ticket || ticket.panel !== panel || ticket.document !== document || message.requestId !== ticket.requestId ||
            message.documentVersion !== ticket.documentVersion) { return applicationSuccess({ ignored: true }); }
        this.exportTicket = null;
        const isCurrent = () => this.panel === panel && this.document === document && document.document?.isClosed !== true &&
            (document.version ?? null) === ticket.documentVersion;
        if (ticket.expiresAt <= Date.now() || !isCurrent()) { return applicationSuccess({ ignored: true }); }
        if (message.type === "svg-error") {
            return this.presentFailure(ApplicationError.invalidRequest("No hay un diagrama renderizado para la revisión actual."), "Error al exportar");
        }
        try {
            this.capabilities.require(WorkspaceCapability.WRITE_FILES);
            assertStandaloneDiagramSvg(message.svg);
            this.savingSvg = true;
            const saved =
                await this.host
                    .saveSvg(message.svg, { isCurrent });

            if (saved) {
                this.presenter.info(
                    "Diagrama exportado correctamente."
                );
            }

            return applicationSuccess({
                saved
            });
        } catch (error) {
            return this.presentFailure(
                error,
                "Error al exportar"
            );
        } finally {
            this.savingSvg = false;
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
            "webview.diagram.ready",
            duration
        );
    }

    async handleDiagramEdit(message, panel) {
        const responsePanel = panel;
        const requestId =
            validRequestId(message.requestId)
                ? message.requestId
                : null;

        const lease = {};
        try {
            if (
                !this.document ||
                !responsePanel ||
                responsePanel !== this.panel ||
                requestId == null
            ) {
                throw DiagramEditingError
                    .invalidIntent(
                        "La solicitud no pertenece al diagrama activo."
                    );
            }

            if (
                typeof this.host
                    .applySourceEdits !==
                "function"
            ) {
                throw DiagramEditingError
                    .applyFailed();
            }

            this.capabilities.require(WorkspaceCapability.EDIT_DIAGRAM_SOURCE);
            if (this.editInFlight != null) { throw DiagramEditingError.invalidIntent("Ya hay una edición del diagrama en curso."); }
            this.editInFlight = lease;
            const document = this.document;
            if (document.version !== message.expectedDocumentVersion) { throw DiagramEditingError.staleDocument(); }
            const source = document.getSource();
            if (source.length > MAX_DIAGRAM_SOURCE_UNITS) { throw DiagramEditingError.invalidIntent("La fuente supera el límite del diagramador."); }
            const capture = this.projection.read(document, source);
            const plan = this.editingService.planFromProjection(capture, {
                expectedDocumentVersion: message.expectedDocumentVersion, intent: message.intent
            });
            if (this.panel !== responsePanel || this.document !== document || document.document !== capture.rawDocument ||
                document.version !== capture.documentVersion) { throw DiagramEditingError.staleDocument(); }
            const applied =
                await this.host
                    .applySourceEdits(
                        document,
                        plan
                    );

            if (!applied) {
                throw DiagramEditingError
                    .staleDocument();
            }

            await responsePanel.postMessage({
                type: "diagram-edit-result",
                requestId,
                ok: true,
                operation: plan.operation
            });
            this.presenter.info(
                diagramEditSuccessMessage(
                    plan.operation
                )
            );

            return applicationSuccess({
                applied: true,
                operation: plan.operation
            });
        } catch (error) {
            const reported = isDocumentAnalysisCancelled(error) ? DiagramEditingError.staleDocument() : error;
            if (this.panel === responsePanel && requestId != null) { await responsePanel.postMessage({
                type: "diagram-edit-result",
                requestId,
                ok: false,
                code: reported?.code ?? null,
                error: getPublicMessage(reported)
            }); }

            return this.presentFailure(
                reported,
                "Edición del diagrama"
            );
        } finally {
            if (this.editInFlight === lease) { this.editInFlight = null; }
        }
    }

    postDiagramModel(panel, document) {
        if (this.panel !== panel || this.document !== document) { return false; }
        const version = document.version ?? null;
        if (this.exportTicket && this.exportTicket.documentVersion !== version) { this.exportTicket = null; }
        const source = document.getSource();
        if (source.length > MAX_DIAGRAM_SOURCE_UNITS) {
            return panel.postMessage({ type: "source-unavailable", documentVersion: version,
                error: "La fuente supera el tamaño máximo admitido por el diagramador (512 KiB de unidades de texto)." });
        }
        const active = () => this.panel === panel && this.document === document &&
            document.document?.isClosed !== true && (document.version ?? null) === version;
        try {
            const capture = this.projection.read(document, source);
            if (!active() || document.document !== capture.rawDocument) { return false; }
            const posted = panel.postMessage({ type: "diagram-model", projection: capture.presentation,
                sourceOrigin: capture.sourceOrigin, documentVersion: version, wholeDocument: capture.wholeDocument,
                selection: document.getSelection() ?? null });
            return posted === false ? panel.postMessage({ type: "source-unavailable", documentVersion: version,
                error: "El modelo del diagrama supera los límites de la vista." }) : posted;
        } catch (error) {
            if (!active() || isDocumentAnalysisCancelled(error)) { return false; }
            this.developerLogger?.error?.("No se pudo construir el modelo del diagrama.", error);
            return panel.postMessage({ type: "source-unavailable", documentVersion: version,
                error: "No se pudo construir el diagrama de la revisión actual." });
        }
    }

    postInitialState(
        panel,
        document
    ) {
        if (
            panel !== this.panel ||
            document !== this.document
        ) {
            return false;
        }

        const source = this.postDiagramModel(
            panel,
            document
        );

        this.postExecutionTrace(
            panel,
            document
        );
        this.postTestCoverage(
            panel,
            document
        );

        return source;
    }

    postSelection(panel, document) {
        if (panel !== this.panel || document !== this.document) { return false; }
        return panel.postMessage({
            type: "selection",
            documentVersion: document.version ?? null,
            location:
                document.getSelection()
        });
    }

    postExecutionTrace(panel, document) {
        if (panel !== this.panel || document !== this.document) { return false; }
        const trace =
            this.executionTraceService
                .getSnapshot();

        if (!trace) {
            return false;
        }

        return panel.postMessage({
            type: "execution-trace",
            documentVersion: document.version ?? null,
            trace:
                documentMatchesTrace(
                    document,
                    trace
                )
                    ? trace
                    : null
        });
    }

    postTestCoverage(panel, document) {
        if (this.testCoverageStore == null || panel !== this.panel || document !== this.document) {
            return false;
        }

        const sourcePath =
            document?.filePath ??
            document?.document?.uri?.fsPath ??
            document?.fileName ?? null;
        const snapshot = sourcePath == null
            ? null
            : this.testCoverageStore
                .getSnapshot(sourcePath);
        const matches = snapshot != null &&
            documentMatchesTestCoverage(
                document,
                snapshot
            );

        return panel.postMessage({
            type: "test-coverage",
            documentVersion: document.version ?? null,
            coverage: matches
                ? createDiagramCoveragePayload(
                    snapshot
                )
                : null
        });
    }

    forwardTestCoverage() {
        if (!this.panel || !this.document) {
            return false;
        }

        return this.postTestCoverage(
            this.panel,
            this.document
        );
    }

    forwardExecutionEvent(event) {
        const panel = this.panel;
        const document = this.document;

        if (
            !panel ||
            !document ||
            !documentMatchesTrace(
                document,
                event.trace ?? event
            )
        ) {
            return;
        }

        if (event.type === "step") {
            this.pendingExecutionSteps.push(
                event
            );
            this.scheduleExecutionFlush();
            return;
        }

        this.flushExecutionSteps();

        this.postExecutionEvent(
            panel,
            event
        );
    }

    scheduleExecutionFlush() {
        if (this.executionFlushTimer != null) {
            return;
        }

        this.executionFlushTimer =
            setTimeout(() => {
                this.executionFlushTimer = null;
                this.flushExecutionSteps();
            }, 40);
    }

    flushExecutionSteps() {
        if (this.executionFlushTimer != null) {
            clearTimeout(
                this.executionFlushTimer
            );
            this.executionFlushTimer = null;
        }

        if (
            this.pendingExecutionSteps.length ===
                0
        ) {
            return;
        }

        const events =
            this.pendingExecutionSteps;

        this.pendingExecutionSteps = [];

        const first = events[0];
        const panel = this.panel;

        if (!panel || !this.document || !documentMatchesTrace(this.document, first)) {
            return;
        }

        this.postExecutionEvent(
            panel,
            {
                type: "steps",
                traceId: first.traceId,
                sourcePath:
                    first.sourcePath,
                documentVersion:
                    first.documentVersion,
                steps: events.map(
                    event => event.step
                )
            }
        );
    }

    postExecutionEvent(panel, event) {
        Promise.resolve(
            panel.postMessage({
                type: "execution-event",
                documentVersion: this.document?.version ?? null,
                event
            })
        ).catch(error => {
            this.developerLogger.error?.(
                "Error forwarding CLRS execution trace:",
                error
            );
        });
    }

    dispose() {
        this.traceResource?.dispose?.();
        this.traceResource = null;
        this.coverageResource?.dispose?.();
        this.coverageResource = null;
        this.disposePanel();
    }

    disposePanel() {
        const panel = this.panel;

        this.panel = null;
        this.document = null;
        this.panelContext = null;
        this.webviewOpenedAt = null;
        this.disposePanelResources();
        panel?.dispose?.();
    }

    disposePanelResources() {
        this.exportTicket = null;
        this.editInFlight = null;
        if (this.executionFlushTimer != null) {
            clearTimeout(
                this.executionFlushTimer
            );
            this.executionFlushTimer = null;
        }

        this.pendingExecutionSteps = [];

        for (
            const resource
            of this.panelResources
        ) {
            resource?.dispose?.();
        }

        this.panelResources = [];
    }

    presentFailure(
        error,
        fallbackTitle = null
    ) {
        const result =
            applicationFailure(error);

        this.presenter.present(result, {
            fallbackTitle
        });

        return result;
    }
}

function diagramEditSuccessMessage(operation) {
    switch (operation) {
        case "insert-node":
            return "Figura insertada en el código fuente.";
        case "create-function":
            return "Función creada en el código fuente.";
        case "delete-node":
            return "Figura eliminada del código fuente.";
        default:
            return "Figura actualizada en el código fuente.";
    }
}

function validRequestId(value) {
    return (
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= 128 &&
        /^[A-Za-z0-9_-]+$/u.test(value)
    );
}

function sameDiagramDocument(left, right) {
    if (!left || !right) {
        return false;
    }

    if (
        typeof left.matchesSession ===
            "function"
    ) {
        return left.matchesSession(right);
    }

    return (
        typeof left.documentUri === "string" &&
        left.documentUri === right.documentUri
    );
}

function documentMatchesTrace(
    document,
    trace
) {
    if (
        typeof document
            ?.matchesExecutionTrace ===
        "function"
    ) {
        return document
            .matchesExecutionTrace(trace);
    }

    return true;
}

function documentMatchesTestCoverage(
    document,
    snapshot
) {
    if (
        typeof document
            ?.matchesTestCoverage ===
        "function"
    ) {
        return document
            .matchesTestCoverage(snapshot);
    }

    return true;
}

function createDiagramCoveragePayload(snapshot) {
    const coverage = snapshot.coverage;

    return Object.freeze({
        revision: snapshot.revision,
        complete: coverage.complete,
        truncated: coverage.truncated,
        testCount: coverage.testCount,
        evidenceTestCount:
            coverage.evidenceTestCount,
        summary: coverage.summary,
        points: Object.freeze(
            coverage.points.map(point =>
                Object.freeze({
                    pointId: point.pointId,
                    kind: point.kind,
                    name: point.name,
                    location: point.location,
                    hitCount: point.hitCount,
                    outcomeCounts:
                        point.outcomeCounts
                })
            )
        )
    });
}
