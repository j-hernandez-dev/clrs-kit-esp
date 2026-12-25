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
import { isLibraryPath } from "../../src/api/shared/syntax.js";
import { LIBRARY_MODULE_NAMES } from "../../src/api/shared/standard-library.js";
import { createIncludeSpecifier, resolveIncludedSource, scanIncludeHeader } from "../../src/api/host/language.js";
import {
    DiagramEditingError,
    DiagramDocumentProjection,
    DiagramSourceEditService,
    planIncludeAddition,
    planIncludeRemoval
} from "../../src/api/host/visualization.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { MAX_DIAGRAM_SOURCE_UNITS } from "../../src/api/shared/webview.js";
import { assertStandaloneDiagramSvg } from "../security/StandaloneDiagramSvg.js";
import { DiagramIncludeTrail } from "./DiagramIncludeTrail.js";
import { DiagramTests } from "./DiagramTests.js";

const SVG_EXPORT_TIMEOUT_MS = 30_000;
// Al escribir en un archivo incluido, el diagrama espera una pausa.
const INCLUDE_REFRESH_DELAY_MS = 200;
// Analizar un archivo de más de mil líneas tarda más que la pausa entre dos
// teclas: en lugar de dibujar cada una, se espera a que se deje de escribir.
const LARGE_SOURCE_UNITS = 32 * 1024;
const LARGE_SOURCE_DELAY_MS = 200;
const SPLIT_ADVICE = "Repártelo en varios archivos con `incluir`, o selecciona una parte del código y abre su diagrama.";
// Lo que llega seguido de una ejecución se envía junto.
const EXECUTION_FLUSH_MS = 40;
// Pasan a otro archivo, así que sirven aunque se haya cerrado el del panel.
const NAVIGATION_REQUESTS = new Set(["include-open", "trail-open"]);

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
        this.testResultStore =
            options.testResultStore == null
                ? null
                : requirePort(
                    options.testResultStore,
                    "testResultStore",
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
        // Suscripciones del documento enlazado; el panel puede cambiarlo.
        this.documentResources = [];
        // Cada documento que muestra el panel tiene su número de enlace.
        this.bindingId = 0;
        this.awaitingBinding = false;
        this.includeInFlight = false;
        this.includeRefresh = null;
        this.trailRefresh = null;
        this.revisionRefresh = null;
        this.sourceResolver = options.sourceResolver ?? null;
        this.trail = new DiagramIncludeTrail(this.sourceResolver);
        this.tests = new DiagramTests(this.testResultStore);
        this.testsFlushTimer = null;
        this.pendingExecutionSteps = [];
        this.executionFlushTimer = null;
        this.webviewOpenedAt = null;
        this.analysisResource =
            options.documentAnalysisService
                ?.onDidInvalidate?.(keys => {
                    if (keys.includes(this.document?.documentUri)) {
                        this.scheduleIncludeRefresh();
                    }
                }) ?? null;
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
        this.testResultsResource =
            this.testResultStore
                ?.subscribe(sourcePath => {
                    if (this.tests.matches({ sourcePath })) { this.scheduleTests(); }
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
        this.panelContext = context;
        this.bindingId += 1;
        this.awaitingBinding = false;
        this.trail.start(document);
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
            )
        );
        this.bindDocument(panel, document);
        this.documentResources.push(
            this.host.schedule(
                () => {
                    this.postInitialState(
                        panel,
                        document
                    );
                },
                this.initialSourceDelay
            )
        );

        this.panelResources.push(
            panel.onDispose(() => {
                if (this.panel === panel) {
                    this.panel = null;
                    this.document = null;
                    this.panelContext = null;
                    this.trail.clear();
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

    /** Enlaza el panel con un documento y sigue sus cambios. */
    bindDocument(panel, document) {
        this.document = document;
        this.tests.start(document);
        this.documentResources.push(
            this.host.onDocumentChange(
                document,
                () => this.scheduleRevision(panel, document)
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

        const previous = this.trail.previousSources;

        if (previous.length > 0 && this.host.onSourcesChange) {
            this.documentResources.push(
                this.host.onSourcesChange(previous, () => this.scheduleTrailRefresh())
            );
        }
    }

    /**
     * Muestra otro documento en el mismo panel. Las versiones de dos
     * documentos no se comparan, así que hasta que la vista confirme el nuevo
     * enlace se ignora lo que envíe: podría ser de la figura anterior.
     */
    showDocument(document) {
        const panel = this.panel;

        this.disposeDocumentResources();
        this.bindingId += 1;
        this.awaitingBinding = true;
        this.bindDocument(panel, document);
        panel.setTitle?.(this.host.panelTitle?.(document) ?? document.fileName);
        this.postInitialState(panel, document);
    }

    /** Envía la revisión actual; en un archivo grande, cuando se deja de escribir. */
    scheduleRevision(panel, document) {
        const send = () => {
            this.revisionRefresh = null;
            this.postDiagramModel(panel, document);
            this.postExecutionTrace(panel, document);
            this.postTestCoverage(panel, document);
        };

        this.revisionRefresh?.dispose?.();
        this.revisionRefresh = null;
        if (document.getSource().length <= LARGE_SOURCE_UNITS) {
            send();
            return;
        }
        const pending = this.host.schedule(send, LARGE_SOURCE_DELAY_MS);
        this.revisionRefresh = { dispose: () => pending?.dispose?.(), send };
    }

    /** Antes de pedir a la vista algo de la revisión actual, que la tenga. */
    flushRevision() {
        const pending = this.revisionRefresh;
        pending?.dispose();
        pending?.send();
    }

    /** Cambió un archivo incluido: el documento es el mismo, su análisis no. */
    scheduleIncludeRefresh() {
        const { panel, document } = this;

        this.includeRefresh?.dispose?.();
        this.includeRefresh = this.host.schedule(() => {
            this.includeRefresh = null;
            this.postDiagramModel(panel, document);
        }, INCLUDE_REFRESH_DELAY_MS);
    }

    /** Cambió un archivo por el que se pasó: quizá ya no lleva al actual. */
    scheduleTrailRefresh() {
        const { panel } = this;

        this.trailRefresh?.dispose?.();
        this.trailRefresh = this.host.schedule(() => {
            this.trailRefresh = null;
            this.postDocument(panel);
        }, INCLUDE_REFRESH_DELAY_MS);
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
        this.flushRevision();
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
        if (!document || panel == null || panel !== this.panel ||
            (document.document?.isClosed === true && !NAVIGATION_REQUESTS.has(message?.type))) {
            return applicationSuccess({ ignored: true, reason: "stale-panel" });
        }

        if (message?.type === "webview-ready") {
            this.recordWebviewReady();
            this.awaitingBinding = false;

            this.postInitialState(
                panel,
                this.document
            );

            return applicationSuccess({
                ready: true
            });
        }

        if (message?.type === "document-ready") {
            if (message.bindingId === this.bindingId) { this.awaitingBinding = false; }
            return applicationSuccess({ ready: !this.awaitingBinding });
        }
        if (this.awaitingBinding) {
            return applicationSuccess({ ignored: true, reason: "stale-binding" });
        }

        if (message?.type === "trail-open") {
            return message.bindingId === this.bindingId
                ? this.openTrailStep(document, panel, message.step)
                : applicationSuccess({ ignored: true, reason: "stale-binding" });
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
        if (message.type === "include-add") { return this.addInclude(document, panel); }
        if (message.type === "include-remove") { return this.removeInclude(document, message); }
        if (message.type === "include-open") { return this.openInclude(document, panel, message); }
        if (message.type === "select-test") {
            this.tests.choose(message.testId);
            return applicationSuccess({ selected: this.postTests(panel, document) });
        }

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

    /** Elige una biblioteca o un archivo y lo agrega al final de la cabecera. */
    async addInclude(document, panel) {
        if (this.includeInFlight) { return applicationSuccess({ ignored: true, reason: "in-flight" }); }

        this.includeInFlight = true;
        try {
            this.capabilities.require(WorkspaceCapability.EDIT_DIAGRAM_SOURCE);
            this.requireWholeDocument(document);

            const picked = await this.pickInclude(document, panel);
            if (picked == null) { return applicationSuccess({ added: false }); }
            // El diálogo pudo quedar abierto mientras el panel cambiaba.
            if (!this.showsDocument(document, panel)) {
                return applicationSuccess({ ignored: true, reason: "stale-document" });
            }

            const sourceCode = document.getSource();
            const { path, name } = picked.library == null
                ? this.describeIncludedFile(document, sourceCode, picked.file)
                : describeIncludedLibrary(sourceCode, picked.library);

            this.capabilities.require(WorkspaceCapability.EDIT_DIAGRAM_SOURCE);
            await this.applyIncludePlan(document, planIncludeAddition({
                sourceCode, path, documentVersion: document.version
            }));
            this.presenter.info(`Se incluyó «${name}».`);

            return applicationSuccess({ added: true, path });
        } catch (error) {
            return this.presentIncludeFailure(error);
        } finally {
            this.includeInFlight = false;
        }
    }

    /**
     * La biblioteca o el archivo elegido, o null si se canceló. Si el
     * documento ya incluye todas las bibliotecas, pasa directo a los archivos.
     */
    async pickInclude(document, panel) {
        const included = new Set(scanIncludeHeader(document.getSource()).map(include => include.path));
        const libraries = LIBRARY_MODULE_NAMES.filter(library => !included.has(library));

        if (libraries.length > 0) {
            const choice = await this.host.pickIncludeKind(document, libraries);
            if (choice == null || choice.library != null) { return choice; }
            if (!this.showsDocument(document, panel)) { return null; }
        }

        // Las bibliotecas sirven sin guardar; los archivos necesitan una carpeta.
        this.requireIncludeDocument(document);
        const file = await this.host.pickIncludeFile(document);

        return file == null ? null : { library: null, file };
    }

    describeIncludedFile(document, sourceCode, file) {
        const name = fileNameOf(file);
        const target = createIncludeSpecifier(this.sourceResolver, document.filePath, file);
        if (target.problem) { throw DiagramEditingError.includeNotAllowed(target.problem, name); }

        const { includes } = this.projection.read(document, sourceCode).includes;
        if (includes.some(include => this.resolveInclude(document, include.path) === target.sourceId)) {
            throw DiagramEditingError.includeNotAllowed("duplicate", name);
        }

        return { path: target.specifier, name };
    }

    async removeInclude(document, { index, path }) {
        try {
            this.capabilities.require(WorkspaceCapability.EDIT_DIAGRAM_SOURCE);
            this.requireWholeDocument(document);
            await this.applyIncludePlan(document, planIncludeRemoval({
                sourceCode: document.getSource(), index, path, documentVersion: document.version
            }));

            return applicationSuccess({ removed: true, path });
        } catch (error) {
            return this.presentIncludeFailure(error);
        }
    }

    /** Abre el archivo incluido y pasa a mostrar su diagrama en este panel. */
    async openInclude(document, panel, { index, path }) {
        try {
            if (isLibraryPath(path)) { throw DiagramEditingError.includeNotAllowed("library", path); }
            this.requireIncludeDocument(document);

            // La vista solo elige entre lo que está escrito en la cabecera.
            const include = scanIncludeHeader(document.getSource())[index];
            if (include?.path !== path) { throw DiagramEditingError.staleDocument(); }

            const sourceId = this.resolveInclude(document, path);
            if (sourceId == null) { throw DiagramEditingError.includeNotAllowed("missing", path); }

            const next = await this.host.openIncludedDocument(document, sourceId);
            if (this.panel !== panel || this.document !== document) {
                return applicationSuccess({ ignored: true, reason: "stale-document" });
            }
            if (!sameDiagramDocument(document, next)) {
                this.trail.push(next);
                this.showDocument(next);
            }

            return applicationSuccess({ opened: true, document: next });
        } catch (error) {
            return this.presentIncludeFailure(error);
        }
    }

    /** Vuelve a un archivo anterior de la ruta de migas. */
    async openTrailStep(document, panel, step) {
        const entry = this.trail.findPrevious(step);

        if (entry == null) {
            // La ruta se recortó y la vista todavía mostraba el paso.
            this.postDocument(panel);
            return applicationSuccess({ ignored: true, reason: "stale-trail" });
        }

        try {
            const next = await this.host.openIncludedDocument(document, entry.sourceId);
            if (this.panel !== panel || this.document !== document) {
                return applicationSuccess({ ignored: true, reason: "stale-document" });
            }

            this.trail.returnTo(step, next);
            this.showDocument(next);

            return applicationSuccess({ opened: true, document: next });
        } catch (error) {
            return this.presentIncludeFailure(error);
        }
    }

    showsDocument(document, panel) {
        return this.panel === panel && this.document === document && document.document?.isClosed !== true;
    }

    requireWholeDocument(document) {
        if (document.isWholeDocument?.() === false) { throw DiagramEditingError.includeNotAllowed("fragment"); }
    }

    /** La ruta de un archivo se escribe desde la carpeta del documento. */
    requireIncludeDocument(document) {
        this.requireWholeDocument(document);
        if (this.sourceResolver == null || document.document?.isUntitled === true || !document.filePath) {
            throw DiagramEditingError.includeNotAllowed("unsaved");
        }
    }

    resolveInclude(document, path) {
        return resolveIncludedSource(this.sourceResolver, document.filePath, path);
    }

    async applyIncludePlan(document, plan) {
        if (await this.host.applySourceEdits(document, plan) !== true) { throw DiagramEditingError.staleDocument(); }
    }

    presentIncludeFailure(error) {
        return this.presentFailure(
            isDocumentAnalysisCancelled(error) ? DiagramEditingError.staleDocument() : error,
            "Inclusiones"
        );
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
            return this.presentFailure(ApplicationError.invalidRequest(message.reason === "too-large"
                ? "El diagrama es demasiado grande para un solo archivo. Elige una función en «Flujo visible» y expórtala por separado."
                : "No hay un diagrama renderizado para la revisión actual."), "Error al exportar");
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
                error: "El archivo es demasiado grande para dibujarlo. " + SPLIT_ADVICE });
        }
        const active = () => this.panel === panel && this.document === document &&
            document.document?.isClosed !== true && (document.version ?? null) === version;
        try {
            const capture = this.projection.read(document, source);
            if (!active() || document.document !== capture.rawDocument) { return false; }
            this.tests.update(capture);
            const posted = panel.postMessage({ type: "diagram-model", projection: capture.presentation,
                sourceOrigin: capture.sourceOrigin, documentVersion: version, wholeDocument: capture.wholeDocument,
                selection: document.getSelection() ?? null });
            if (posted === false) {
                return panel.postMessage({ type: "source-unavailable", documentVersion: version,
                    error: "El programa tiene demasiadas figuras para dibujarlo entero. " + SPLIT_ADVICE });
            }
            panel.postMessage({ type: "diagram-includes", documentVersion: version, ...capture.includes });
            return posted;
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

        this.postDocument(panel);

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

    /** Presenta el documento enlazado y la ruta por la que se llegó a él. */
    postDocument(panel) {
        if (panel == null || panel !== this.panel || !this.document) { return false; }

        return panel.postMessage({
            type: "diagram-document",
            bindingId: this.bindingId,
            fileName: this.document.fileName ?? "",
            trail: this.trail.describe()
        });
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
        if (this.tests.isActive) { return this.postTests(panel, document, { isInitial: true }); }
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
                    ? localizeTraceSteps(trace)
                    : null
        });
    }

    /** Las pruebas del archivo y los pasos de la elegida: sustituyen a la traza de un programa. */
    postTests(panel, document, options) {
        if (panel == null || panel !== this.panel || document !== this.document) { return false; }

        const { trace, ...tests } = this.tests.describe(this.executionTraceService.getSnapshot(), options);

        return panel.postMessage({
            type: "diagram-tests",
            documentVersion: document.version ?? null,
            ...tests,
            ...(trace === undefined ? {} : { trace: localizeTraceSteps(trace) })
        });
    }

    scheduleTests() {
        if (this.testsFlushTimer == null && this.tests.isActive) {
            this.testsFlushTimer = setTimeout(() => {
                this.testsFlushTimer = null;
                this.postTests(this.panel, this.document);
            }, EXECUTION_FLUSH_MS);
        }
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

        // De sus pruebas llegan resultados completos, y no pasos sueltos.
        if (this.tests.isActive) {
            this.scheduleTests();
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
            }, EXECUTION_FLUSH_MS);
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
                event: localizeExecutionEvent(event)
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
        this.testResultsResource?.dispose?.();
        this.testResultsResource = null;
        this.analysisResource?.dispose?.();
        this.analysisResource = null;
        this.disposePanel();
    }

    disposePanel() {
        const panel = this.panel;

        this.panel = null;
        this.document = null;
        this.panelContext = null;
        this.webviewOpenedAt = null;
        this.trail.clear();
        this.disposePanelResources();
        panel?.dispose?.();
    }

    disposePanelResources() {
        this.disposeDocumentResources();

        for (
            const resource
            of this.panelResources
        ) {
            resource?.dispose?.();
        }

        this.panelResources = [];
    }

    disposeDocumentResources() {
        this.includeRefresh?.dispose?.();
        this.includeRefresh = null;
        this.trailRefresh?.dispose?.();
        this.trailRefresh = null;
        this.revisionRefresh?.dispose();
        this.revisionRefresh = null;
        this.exportTicket = null;
        this.editInFlight = null;
        if (this.executionFlushTimer != null) {
            clearTimeout(
                this.executionFlushTimer
            );
            this.executionFlushTimer = null;
        }
        clearTimeout(this.testsFlushTimer);
        this.testsFlushTimer = null;

        this.pendingExecutionSteps = [];

        for (
            const resource
            of this.documentResources
        ) {
            resource?.dispose?.();
        }

        this.documentResources = [];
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

function fileNameOf(filePath) {
    return filePath.slice(Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\")) + 1);
}

/** El documento pudo cambiar mientras se elegía la biblioteca. */
function describeIncludedLibrary(sourceCode, library) {
    if (scanIncludeHeader(sourceCode).some(include => include.path === library)) {
        throw DiagramEditingError.includeNotAllowed("duplicate", library);
    }

    return { path: library, name: library };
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

const UNNAMED_SOURCE = "un archivo incluido";

/**
 * El diagrama dibuja solo el documento: un paso de un archivo incluido se
 * cuenta y dice de qué archivo es, pero llega sin ubicación porque no tiene
 * nodo en este diagrama.
 */
function localizeStep(step) {
    return step?.location?.sourceIndex == null
        ? step
        : { ...step, location: null, sourceName: step.sourceName ?? UNNAMED_SOURCE };
}

export function localizeTraceSteps(trace) {
    return Array.isArray(trace?.steps)
        ? { ...trace, steps: trace.steps.map(localizeStep) }
        : trace;
}

export function localizeExecutionEvent(event) {
    switch (event?.type) {
        case "start":
            return { ...event, trace: localizeTraceSteps(event.trace) };
        case "steps":
            return { ...event, steps: event.steps.map(localizeStep) };
        case "step":
            return { ...event, step: localizeStep(event.step) };
        default:
            return event;
    }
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

function createDiagramCoveragePayload({ revision, coverage }) {
    return Object.freeze({ revision, ...coverage });
}
