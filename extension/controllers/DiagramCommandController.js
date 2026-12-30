import { ApplicationError, applicationFailure, applicationSuccess, requirePort } from "../../src/api/shared/application.js";
import { MAX_DIAGRAM_SOURCE_UNITS } from "../../src/api/shared/webview.js";
import { isDocumentAnalysisCancelled } from "../../src/api/host/language.js";
import { DiagramDocumentProjection, DiagramSourceEditService } from "../../src/api/host/visualization.js";
import { isSdkProblem } from "../sdk/SdkLocator.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { DiagramBinding, ignoreRequest } from "./DiagramBinding.js";
import { DiagramEditRequests } from "./DiagramEditRequests.js";
import { DiagramExecutionFeed } from "./DiagramExecutionFeed.js";
import { DiagramIncludeActions } from "./DiagramIncludeActions.js";
import { DiagramSvgExport } from "./DiagramSvgExport.js";

// Al escribir en un archivo incluido, el diagrama espera una pausa.
const INCLUDE_REFRESH_DELAY_MS = 200;
// Analizar un archivo de más de mil líneas tarda más que la pausa entre dos
// teclas: en lugar de dibujar cada una, se espera a que se deje de escribir.
const LARGE_SOURCE_UNITS = 32 * 1024;
const LARGE_SOURCE_DELAY_MS = 200;
const SPLIT_ADVICE = "Repártelo en varios archivos con `incluir`, o selecciona una parte del código y abre su diagrama.";
// Pasan a otro archivo, así que sirven aunque se haya cerrado el del panel.
const NAVIGATION_REQUESTS = new Set(["include-open", "trail-open"]);

/**
 * El panel del diagrama: qué documento muestra, cuándo se vuelve a dibujar y quién
 * atiende cada petición de la vista.
 */
export class DiagramCommandController {

    constructor(options) {
        this.capabilities = requirePort(options.capabilities, "workspaceCapabilities", ["check", "require"]);
        this.host = requirePort(options.host, "diagramHost", [
            "getActiveDocument", "createPanel", "schedule", "onDocumentChange", "onSelectionChange",
            "revealLocation", "saveDocument", "saveSvg"
        ]);
        this.presenter = requirePort(options.presenter, "notificationPresenter", ["present", "info"]);
        this.executeDocument = options.executeDocument ?? null;
        this.stopDocument = options.stopDocument ?? null;
        this.developerLogger = options.developerLogger ?? console;
        this.performanceMonitor = options.performanceMonitor == null ? null
            : requirePort(options.performanceMonitor, "performanceMonitor", ["now", "record"]);
        const readTree = (sourceCode, readOptions) => options.programReader.readTree(sourceCode, readOptions);

        this.projection = options.projection ?? new DiagramDocumentProjection({
            documentAnalysisService: options.documentAnalysisService,
            readTree,
            performanceMonitor: options.performanceMonitor
        });
        this.initialSourceDelay = options.initialSourceDelay;

        if (!Number.isFinite(this.initialSourceDelay) || this.initialSourceDelay < 0) {
            throw ApplicationError.configuration("initialSourceDelay", "un número mayor o igual que cero");
        }

        const shared = {
            host: this.host, capabilities: this.capabilities, presenter: this.presenter,
            presentFailure: (error, title) => this.presentFailure(error, title)
        };

        this.edits = new DiagramEditRequests({
            ...shared, projection: this.projection, readTree, editingService: options.editingService ?? new DiagramSourceEditService()
        });
        this.svgExport = new DiagramSvgExport(shared);
        this.includes = new DiagramIncludeActions({
            ...shared, sourceResolver: options.sourceResolver ?? null, showDocument: document => this.showDocument(document)
        });
        this.execution = new DiagramExecutionFeed({
            executionTraceService: requirePort(options.executionTraceService, "executionTraceService", ["getSnapshot", "subscribe"]),
            testCoverageStore: requireStore(options.testCoverageStore, "testCoverageStore"),
            testResultStore: requireStore(options.testResultStore, "testResultStore"),
            logger: this.developerLogger
        });

        /** @type {DiagramBinding|null} */
        this.binding = null;
        this.bindingId = 0;
        this.panelResources = [];
        this.includeRefresh = null;
        this.trailRefresh = null;
        this.revisionRefresh = null;
        // Termina cuando la vista tiene la última revisión que se empezó a leer.
        this.revisionPosted = Promise.resolve();
        this.webviewOpenedAt = null;
        this.analysisResource = options.documentAnalysisService?.onDidInvalidate?.(keys => {
            if (keys.includes(this.document?.documentUri)) { this.#scheduleIncludeRefresh(); }
        }) ?? null;
    }

    get panel() {
        return this.binding?.panel ?? null;
    }

    get document() {
        return this.binding?.document ?? null;
    }

    get trail() {
        return this.includes.trail;
    }

    /** @param {any} [uri] el documento del botón que se pulsó */
    async toggleDiagram(context, uri = null) {
        const document = this.host.getActiveDocument(uri);

        if (document == null && this.binding == null) {
            return this.presentFailure(ApplicationError.noActiveDocument());
        }

        if (document != null && !isSameDocument(this.document, document)) {
            return this.openDiagram(context, document);
        }

        const change = document == null ? null : this.document.adopt?.(document);

        this.panel.reveal();

        if (change?.isReopened) { this.showDocument(this.document); }
        else { this.postInitialState(this.binding); }

        return applicationSuccess({ panel: this.panel, document: this.document, reused: true });
    }

    openDiagram(context, document) {
        this.disposePanel();

        const panel = this.host.createPanel(context, document);

        this.webviewOpenedAt = this.performanceMonitor?.now() ?? null;
        this.panelResources.push(
            panel.onMessage(message => this.handlePanelMessage(message, panel)),
            panel.onDispose(() => {
                if (this.panel === panel) { this.#release(); }
            })
        );
        this.trail.start(document);

        const binding = this.#bind(panel, document, { isConfirmed: true });

        binding.own(this.host.schedule(() => this.postInitialState(binding), this.initialSourceDelay));

        return applicationSuccess({ panel, document, reused: false });
    }

    /** Muestra otro documento en el mismo panel, o el mismo si VS Code volvió a abrirlo. */
    showDocument(document) {
        const binding = this.#bind(this.panel, document, { isConfirmed: false });

        binding.panel.setTitle?.(this.host.panelTitle?.(document) ?? document.fileName);
        this.postInitialState(binding);
    }

    /** Enlaza el panel con un documento y sigue sus cambios. */
    #bind(panel, document, options) {
        this.#cancelRefreshes();
        this.binding?.dispose();

        const binding = new DiagramBinding(this.bindingId += 1, panel, document, options);
        const previousSources = this.trail.previousSources;

        this.binding = binding;
        this.execution.bind(binding);
        binding.own(
            this.host.onDocumentChange(document, change => {
                if (change?.isReopened) { this.showDocument(document); }
                else { this.#scheduleRevision(binding); }
            }),
            this.host.onSelectionChange(document, () => this.#postSelection(binding))
        );

        if (previousSources.length > 0 && this.host.onSourcesChange) {
            binding.own(this.host.onSourcesChange(previousSources, () => this.#scheduleTrailRefresh()));
        }

        return binding;
    }

    /** Envía la revisión actual; en un archivo grande, cuando se deja de escribir. */
    #scheduleRevision(binding) {
        const send = async () => {
            this.revisionRefresh = null;
            await this.postDiagramModel(binding);
            this.execution.post();
        };

        this.revisionRefresh?.dispose();
        this.revisionRefresh = null;

        if (binding.document.getSource().length <= LARGE_SOURCE_UNITS) {
            void send();
        } else {
            const pending = this.host.schedule(send, LARGE_SOURCE_DELAY_MS);

            this.revisionRefresh = { dispose: () => pending?.dispose?.(), send };
        }
    }

    /** Antes de pedir a la vista algo de la revisión actual, que la tenga. */
    async #flushRevision() {
        const pending = this.revisionRefresh;

        pending?.dispose();
        await pending?.send();
        await this.revisionPosted;
    }

    /** Cambió un archivo incluido: el documento es el mismo, su análisis no. */
    #scheduleIncludeRefresh() {
        this.includeRefresh?.dispose?.();
        this.includeRefresh = this.host.schedule(() => {
            this.includeRefresh = null;
            void this.postDiagramModel();
        }, INCLUDE_REFRESH_DELAY_MS);
    }

    /** Cambió un archivo por el que se pasó: quizá ya no lleva al actual. */
    #scheduleTrailRefresh() {
        this.trailRefresh?.dispose?.();
        this.trailRefresh = this.host.schedule(() => {
            this.trailRefresh = null;
            this.postDocument();
        }, INCLUDE_REFRESH_DELAY_MS);
    }

    async exportSvg() {
        await this.#flushRevision();

        return this.svgExport.request(this.binding);
    }

    async handlePanelMessage(message, panel) {
        const { binding } = this;

        if (binding == null || panel !== binding.panel) { return ignoreRequest("stale-panel"); }

        if (message.type === "document-ready") {
            if (message.bindingId === binding.id) { binding.isConfirmed = true; }

            return applicationSuccess({ ready: binding.isConfirmed });
        }

        if (message.type !== "webview-ready" && !binding.isConfirmed) { return ignoreRequest("stale-binding"); }

        if (binding.isClosed && !NAVIGATION_REQUESTS.has(message.type)) {
            return this.#handleAfterReopening(message, binding);
        }

        return this.#handleRequest(message, binding);
    }

    /**
     * El archivo se cerró en el editor, pero su diagrama sigue a la vista: usarlo
     * vuelve a abrirlo. Si entretanto cambió, se ve lo que tiene ahora.
     */
    async #handleAfterReopening(message, binding) {
        const { document } = binding;

        try {
            const change = await this.host.reopenDocument(document);

            // Los avisos de VS Code pudieron adelantarse y enlazarlo ya.
            if (change?.isReopened && this.binding === binding) { this.showDocument(document); }
        } catch (error) {
            this.developerLogger.error?.("No se pudo volver a abrir el documento del diagrama.", error);

            return this.#rejectMissing(message, binding,
                `No se pudo abrir «${document.fileName}». Puede que se haya movido, eliminado o cambiado de nombre.`);
        }

        if (this.binding === binding) { return this.#handleRequest(message, binding); }

        // La figura es de lo que se veía antes, pero sirve para mostrar el archivo.
        return message.type === "navigate" && this.document === document
            ? this.#reveal(document, message.location)
            : ignoreRequest("stale-document");
    }

    /** El archivo ya no está: quien esperaba algo recibe el motivo. */
    #rejectMissing({ type, requestId }, binding, reason) {
        if (type === "webview-ready") {
            // Una vista recién cargada todavía no enseña nada.
            binding.isConfirmed = true;
            this.postDocument();
            binding.post({ type: "source-unavailable", documentVersion: binding.version, error: reason });

            return ignoreRequest("missing-document");
        }

        const error = ApplicationError.invalidRequest(reason);

        return type === "diagram-edit" ? this.edits.reject(binding, requestId, error) : this.presentFailure(error);
    }

    async #handleRequest(message, binding) {
        switch (message.type) {
            case "webview-ready":
                this.#recordWebviewReady();
                binding.isConfirmed = true;
                await this.postInitialState(binding);

                return applicationSuccess({ ready: true });
            case "trail-open":
                return message.bindingId === binding.id
                    ? await this.includes.returnTo(binding, message.step) ?? this.#rejectTrailStep()
                    : ignoreRequest("stale-binding");
            case "diagram-edit":
                return this.edits.handle(binding, message);
            case "svg":
            case "svg-error":
                return this.svgExport.finish(binding, message);
        }

        if (message.documentVersion !== binding.version) { return ignoreRequest("stale-document"); }

        switch (message.type) {
            case "request-export-svg": return this.exportSvg();
            case "include-add": return this.includes.add(binding);
            case "include-remove": return this.includes.remove(binding, message);
            case "include-open": return this.includes.open(binding, message);
            case "select-test": return applicationSuccess({ selected: this.execution.chooseTest(message.testId) });
            case "navigate": return this.#reveal(binding.document, message.location);
            case "execute-document": return this.#execute(binding);
            case "stop-document": return this.#stop(binding);
            case "save-document": return this.#save(binding);
            default: return applicationSuccess({ ignored: true });
        }
    }

    async #reveal(document, location) {
        return this.#attempt(async () =>
            applicationSuccess({ navigated: await this.host.revealLocation(document, location) }));
    }

    async #execute(binding) {
        const { document, version } = binding;
        const { documentUri } = document;

        return this.#attempt(async () => {
            if (this.executeDocument == null) {
                throw ApplicationError.invalidRequest("No hay un archivo CLRS enlazado al diagrama para ejecutar.");
            }

            this.capabilities.require(WorkspaceCapability.RUN_PROGRAM);

            // Al guardarlo por primera vez cambia de archivo, y con él de versión.
            const result = await this.executeDocument(document, () => binding.isCurrent &&
                (document.documentUri !== documentUri || binding.version === version));

            this.#followSavedDocument(binding, documentUri);

            return result;
        }, "Error al ejecutar");
    }

    async #stop({ document }) {
        return this.#attempt(async () => {
            if (this.stopDocument == null) {
                throw ApplicationError.invalidRequest("No hay una ejecución CLRS enlazada al diagrama para detener.");
            }

            return this.stopDocument(document);
        }, "Error al detener la ejecución");
    }

    async #save(binding) {
        const { documentUri } = binding.document;

        return this.#attempt(async () => {
            this.capabilities.require(WorkspaceCapability.WRITE_FILES);

            const saved = await this.host.saveDocument(binding.document);

            if (saved) {
                this.#followSavedDocument(binding, documentUri);
                this.presenter.info("Archivo CLRS guardado.");
            }

            return applicationSuccess({ saved });
        }, "Error al guardar");
    }

    /** «Guardar como» crea otro documento, con su propia cuenta de versiones. */
    #followSavedDocument(binding, previousUri) {
        if (binding.isShown && binding.document.documentUri !== previousUri) {
            this.trail.start(binding.document);
            this.showDocument(binding.document);
        }
    }

    /** La ruta se recortó y la vista todavía mostraba el paso. */
    #rejectTrailStep() {
        this.postDocument();

        return ignoreRequest("stale-trail");
    }

    /** Presenta el documento enlazado, su diagrama y lo que se sabe de su ejecución. */
    async postInitialState(binding = this.binding) {
        if (!binding?.isShown) { return false; }

        this.postDocument();

        const posted = await this.postDiagramModel(binding);

        this.execution.post();

        return posted;
    }

    /** El archivo que se ve y la ruta por la que se llegó a él. */
    postDocument() {
        return this.binding?.post({
            type: "diagram-document",
            bindingId: this.binding.id,
            fileName: this.document.fileName ?? "",
            trail: this.trail.describe()
        }) ?? false;
    }

    /** Lee la revisión actual y la envía. Si mientras tanto cambia, no: ya se está leyendo la siguiente. */
    postDiagramModel(binding = this.binding) {
        const posted = this.#readDiagramModel(binding);

        this.revisionPosted = posted;

        return posted;
    }

    async #readDiagramModel(binding) {
        if (!binding?.isCurrent) { return false; }

        const { document, version } = binding;
        const reject = error => binding.post({ type: "source-unavailable", documentVersion: version, error });
        const source = document.getSource();

        if (source.length > MAX_DIAGRAM_SOURCE_UNITS) {
            return reject("El archivo es demasiado grande para dibujarlo. " + SPLIT_ADVICE);
        }

        try {
            const capture = await this.projection.read(document, source);

            if (!binding.isCurrent || binding.version !== version || document.document !== capture.rawDocument) { return false; }
            this.execution.tests.update(capture);

            const posted = binding.post({
                type: "diagram-model", projection: capture.presentation, sourceOrigin: capture.sourceOrigin,
                documentVersion: version, wholeDocument: capture.wholeDocument, selection: document.getSelection() ?? null
            });

            if (posted === false) { return reject("El programa tiene demasiadas figuras para dibujarlo entero. " + SPLIT_ADVICE); }
            binding.post({ type: "diagram-includes", documentVersion: version, ...capture.includes });

            return posted;
        } catch (error) {
            if (!binding.isCurrent || binding.version !== version || isDocumentAnalysisCancelled(error)) { return false; }
            this.developerLogger.error?.("No se pudo construir el modelo del diagrama.", error);

            // Sin CLRS SDK, el motivo es lo que hay que hacer.
            return reject(isSdkProblem(error) ? error.publicMessage : "No se pudo construir el diagrama de la revisión actual.");
        }
    }

    #postSelection(binding) {
        return binding.post({ type: "selection", documentVersion: binding.version, location: binding.document.getSelection() });
    }

    #recordWebviewReady() {
        if (this.webviewOpenedAt == null) { return; }

        this.performanceMonitor.record("webview.diagram.ready", Math.max(0, this.performanceMonitor.now() - this.webviewOpenedAt));
        this.webviewOpenedAt = null;
    }

    dispose() {
        this.execution.dispose();
        this.analysisResource?.dispose?.();
        this.analysisResource = null;
        this.disposePanel();
    }

    disposePanel() {
        const { panel } = this;

        this.#release();
        panel?.dispose?.();
    }

    /** Suelta todo lo del panel, que se cierra o ya se cerró. */
    #release() {
        this.#cancelRefreshes();
        this.binding?.dispose();
        this.binding = null;
        this.execution.bind(null);
        this.trail.clear();
        this.webviewOpenedAt = null;

        for (const resource of this.panelResources.splice(0)) { resource?.dispose?.(); }
    }

    #cancelRefreshes() {
        for (const name of ["includeRefresh", "trailRefresh", "revisionRefresh"]) {
            this[name]?.dispose?.();
            this[name] = null;
        }
    }

    async #attempt(action, title = null) {
        try {
            return await action();
        } catch (error) {
            return this.presentFailure(error, title);
        }
    }

    presentFailure(error, fallbackTitle = null) {
        const result = applicationFailure(error);

        this.presenter.present(result, { fallbackTitle });

        return result;
    }
}

function requireStore(store, name) {
    return store == null ? null : requirePort(store, name, ["getSnapshot", "subscribe"]);
}

/** El mismo archivo y la misma parte de él. */
function isSameDocument(left, right) {
    return left != null && (left.matchesSession?.(right) ?? left.documentUri === right.documentUri);
}
