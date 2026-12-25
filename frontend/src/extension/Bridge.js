import {
    requirePort
} from "../../../src/api/shared/application.js";
import {
    createVisualizationMessage, decodeVisualizationMessage, MAX_DIAGRAM_SVG_UNITS, WebviewDirection, WebviewMode
} from "../../../src/api/shared/webview.js";
import { isWebviewHostEvent } from "./WebviewHostEvents.js";

/**
 * Adaptador entre la aplicación web y el webview de VS Code.
 */
export class WebviewBridge {

    constructor(options = {}) {
        this.eventTarget =
            options.eventTarget === undefined
                ? globalThis.window ?? null
                : options.eventTarget;
        this.acquireApi =
            options.acquireVsCodeApi ===
            undefined
                ? globalThis
                    .acquireVsCodeApi
                : options.acquireVsCodeApi;
        this.exportSvg = options.exportSvg;
        this.logger =
            options.logger ?? console;
        this.vscodeApi = null;
        this.apiResolved = false;
        this.connected = false;
        this.warnedOutsideVsCode = false;
        this.onDiagramModel = null;
        this.onDocument = null;
        this.onIncludes = null;
        this.onTrail = null;
        this.onSelection = null;
        this.onExecutionTrace = null;
        this.onTests = null;
        this.onTestCoverage = null;
        this.onDiagramEditResult = null;
        this.onSourceUnavailable = null;
        this.onError = null;
        this.editRequestCounter = 0;
        this.documentVersion = null;
        this.receivedSource = false;
        this.bindingId = null;
        this.exportRequests = new Set();
        this.messageListener = event => {
            void this.handleMessage(event)
                .catch(error => {
                    this.reportError(error);
                });
        };
    }

    connect(options = {}) {
        this.onDiagramModel = options.onDiagramModel ?? this.onDiagramModel;
        this.onDocument = options.onDocument ?? this.onDocument;
        this.onIncludes = options.onIncludes ?? this.onIncludes;
        this.onTrail = options.onTrail ?? this.onTrail;
        this.onError =
            options.onError ??
            this.onError;
        this.onSelection =
            options.onSelection ??
            this.onSelection;
        this.onExecutionTrace =
            options.onExecutionTrace ??
            this.onExecutionTrace;
        this.onTests = options.onTests ?? this.onTests;
        this.onTestCoverage =
            options.onTestCoverage ??
            this.onTestCoverage;
        this.onDiagramEditResult =
            options.onDiagramEditResult ??
            this.onDiagramEditResult;
        this.onSourceUnavailable = options.onSourceUnavailable ?? this.onSourceUnavailable;

        if (this.connected) {
            return () => this.disconnect();
        }

        this.resolveVsCodeApi();

        if (
            this.eventTarget &&
            typeof this.eventTarget
                .addEventListener ===
                "function"
        ) {
            this.eventTarget.addEventListener(
                "message",
                this.messageListener
            );
            this.connected = true;
        }

        this.notifyReady();

        return () => this.disconnect();
    }

    disconnect() {
        if (
            this.connected &&
            this.eventTarget &&
            typeof this.eventTarget
                .removeEventListener ===
                "function"
        ) {
            this.eventTarget
                .removeEventListener(
                    "message",
                    this.messageListener
                );
        }

        this.connected = false;
    }

    async handleMessage(event) {
        if (!isWebviewHostEvent(event, this.eventTarget)) { return { handled: false, type: null }; }
        let message;
        try { message = decodeVisualizationMessage(WebviewMode.DIAGRAM, WebviewDirection.RESPONSE, event.data); }
        catch { return { handled: false, type: null }; }
        if (message.type === "diagram-document") { return this.bindDocument(message); }
        const hasRevision = Object.hasOwn(message, "documentVersion");
        const isSource = message.type === "diagram-model" || message.type === "source-unavailable";
        if (isSource) {
            if (this.documentVersion != null && (message.documentVersion == null || message.documentVersion < this.documentVersion)) {
                return { handled: false, type: message.type };
            }
            this.documentVersion = message.documentVersion;
            this.receivedSource = message.type === "diagram-model";
        } else if (hasRevision && (!this.receivedSource || message.documentVersion !== this.documentVersion)) {
            if (message.type === "export-svg") { this.finishSvgExport(message, null); }
            return { handled: false, type: message.type };
        }

        switch (message?.type) {
            case "diagram-model":
                this.onDiagramModel?.(message);
                this.onSelection?.(
                    message.selection ?? null
                );

                return {
                    handled: true,
                    type: message.type
                };

            case "diagram-includes":
                this.onIncludes?.(message);

                return {
                    handled: true,
                    type: message.type
                };

            case "selection":
                this.onSelection?.(
                    message.location ?? null
                );

                return {
                    handled: true,
                    type: "selection"
                };

            case "source-unavailable":
                this.onSourceUnavailable?.(message);
                this.onSelection?.(null);
                return { handled: true, type: message.type };

            case "execution-trace":
            case "execution-event":
                this.onExecutionTrace?.(
                    message
                );

                return {
                    handled: true,
                    type: message.type
                };

            case "diagram-tests":
                this.onTests?.(message);

                return {
                    handled: true,
                    type: message.type
                };

            case "test-coverage":
                this.onTestCoverage?.(message);

                return {
                    handled: true,
                    type: message.type
                };

            case "diagram-edit-result":
                this.onDiagramEditResult?.(
                    message
                );

                return {
                    handled: true,
                    type: message.type
                };

            case "export-svg":
                if (!this.vscodeApi) {
                    return {
                        handled: false,
                        type: "export-svg"
                    };
                }

                return this.exportDiagram(message);

            default:
                return {
                    handled: false,
                    type:
                        message?.type ?? null
                };
        }
    }

    /**
     * El panel muestra otro documento: su numeración de versiones empieza de
     * nuevo. La confirmación permite al host volver a atender esta vista.
     */
    bindDocument(message) {
        if (message.bindingId !== this.bindingId) {
            this.bindingId = message.bindingId;
            this.documentVersion = null;
            this.receivedSource = false;
            this.onDocument?.(message);
        }

        // La ruta puede cambiar sin que cambie el documento.
        this.onTrail?.(message.trail);
        this.post({ type: "document-ready", bindingId: message.bindingId });

        return { handled: true, type: message.type };
    }

    async exportDiagram(ticket) {
        if (this.exportRequests.has(ticket.requestId)) { return { handled: false, type: "export-svg" }; }
        this.exportRequests.add(ticket.requestId);
        const bindingId = this.bindingId;
        try {
            if (!this.exportSvg) { throw new Error("No hay un exportador de diagramas disponible."); }
            const svg = await this.exportSvg({ expectedDocumentVersion: ticket.documentVersion, bindingId });
            const accepted = this.receivedSource && bindingId === this.bindingId &&
                ticket.documentVersion === this.documentVersion && this.finishSvgExport(ticket, svg);
            if (!accepted) { this.finishSvgExport(ticket, null); }
            return { handled: accepted, type: "export-svg", ...(accepted ? { svg } : {}) };
        } catch (error) {
            this.finishSvgExport(ticket, null);
            this.reportError(error);
            return { handled: false, type: "export-svg" };
        } finally {
            this.exportRequests.delete(ticket.requestId);
        }
    }

    finishSvgExport({ requestId, documentVersion }, svg) {
        if (svg?.length > MAX_DIAGRAM_SVG_UNITS) {
            return this.post({ type: "svg-error", requestId, documentVersion, reason: "too-large" });
        }
        return this.post(svg == null ? { type: "svg-error", requestId, documentVersion }
            : { type: "svg", requestId, documentVersion, svg });
    }

    requestSvgExport() {
        return this.requestForSource("request-export-svg");
    }

    navigateToLocation(location, nodeId = null) {
        return this.receivedSource && this.post({ type: "navigate", location, nodeId, documentVersion: this.documentVersion });
    }

    requestDiagramEdit(
        intent,
        expectedDocumentVersion
    ) {
        if (!this.receivedSource || expectedDocumentVersion !== this.documentVersion) {
            return null;
        }

        const requestId =
            `diagram-edit-${++this.editRequestCounter}`;

        return this.post({
            type: "diagram-edit",
            requestId,
            expectedDocumentVersion,
            intent
        }) ? requestId : null;
    }

    requestDocumentSave() {
        return this.requestForSource("save-document");
    }

    requestCodeExecution() {
        return this.requestForSource("execute-document");
    }

    requestCodeStop() {
        return this.requestForSource("stop-document");
    }

    /** Pide ver otra prueba: sus pasos los guarda el Host. */
    requestTestSelection(testId) {
        return this.receivedSource && this.post({ type: "select-test", documentVersion: this.documentVersion, testId });
    }

    /** Volver no depende de la revisión del documento actual. */
    requestTrailOpen(step) {
        return this.bindingId != null && this.post({ type: "trail-open", bindingId: this.bindingId, step });
    }

    requestIncludeAdd() {
        return this.requestForSource("include-add");
    }

    requestIncludeRemove(include) {
        return this.requestForInclude("include-remove", include);
    }

    requestIncludeOpen(include) {
        return this.requestForInclude("include-open", include);
    }

    requestForInclude(type, { index, path }) {
        return this.receivedSource && this.post({ type, documentVersion: this.documentVersion, index, path });
    }

    requestForSource(type) {
        return this.receivedSource && this.post({ type, documentVersion: this.documentVersion });
    }

    post(message) {
        if (!this.vscodeApi) { return false; }
        try {
            this.vscodeApi.postMessage(createVisualizationMessage(WebviewMode.DIAGRAM, WebviewDirection.REQUEST, message));
            return true;
        } catch (error) {
            this.reportError(error);
            return false;
        }
    }

    notifyReady() { return this.post({ type: "webview-ready" }); }

    resolveVsCodeApi() {
        if (this.apiResolved) {
            return this.vscodeApi;
        }

        this.apiResolved = true;

        if (
            typeof this.acquireApi ===
            "function"
        ) {
            try {
                this.vscodeApi =
                    this.acquireApi();
            } catch (error) {
                this.reportError(error);
            }
        }

        if (
            !this.vscodeApi &&
            !this.warnedOutsideVsCode
        ) {
            this.warnedOutsideVsCode = true;
            this.logger.warn(
                "Running outside VS Code."
            );
        }

        return this.vscodeApi;
    }

    reportError(error) {
        if (this.onError) {
            this.onError(error);
            return;
        }

        this.logger.error(
            "Webview bridge error:",
            error
        );
    }
}

/**
 * Fachada histórica. Devuelve ahora una función de limpieza.
 */
export function initializeBridge(options = {}) {
    const bridge =
        requirePort(
            options.bridge,
            "webviewBridge",
            ["connect"]
        );

    return bridge.connect(options);
}
