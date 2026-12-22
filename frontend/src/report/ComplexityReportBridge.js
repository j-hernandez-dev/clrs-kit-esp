import { createVisualizationMessage, decodeVisualizationMessage, WebviewDirection, WebviewMode } from "../../../src/api/shared/webview.js";
import { isWebviewHostEvent } from "../extension/WebviewHostEvents.js";

export class ComplexityReportBridge {

    constructor(options = {}) {
        this.eventTarget =
            options.eventTarget ??
            globalThis.window;
        this.acquireApi =
            options.acquireVsCodeApi ??
            globalThis.acquireVsCodeApi;
        this.vscodeApi = null;
        this.apiResolved = false;
        this.listener = null;
        this.documentVersion = null;
        this.reportAvailable = false;
    }

    connect(listener) {
        if (!this.apiResolved) {
            this.apiResolved = true;
            this.vscodeApi =
                typeof this.acquireApi ===
                "function"
                    ? this.acquireApi()
                    : null;
        }
        if (this.listener) { this.eventTarget?.removeEventListener("message", this.listener); }
        const receive = event => {
            if (!isWebviewHostEvent(event, this.eventTarget)) { return; }
            let message;
            try { message = decodeVisualizationMessage(WebviewMode.REPORT, WebviewDirection.RESPONSE, event.data); }
            catch { return; }
            if (this.documentVersion != null && (message.documentVersion == null || message.documentVersion < this.documentVersion)) { return; }
            this.documentVersion = message.documentVersion;
            if (message.type !== "export-pdf") { this.reportAvailable = message.type === "complexity-report"; }
            listener(message);
        };
        this.listener = receive;
        this.eventTarget?.addEventListener(
            "message",
            receive
        );
        this.post({ type: "ready" });

        return () => {
            this.eventTarget?.removeEventListener("message", receive);
            if (this.listener === receive) { this.listener = null; }
        };
    }

    selectFunction(functionId) {
        return this.reportAvailable && this.post({
            type: "select-function",
            functionId,
            documentVersion: this.documentVersion
        });
    }

    navigate(location) {
        return this.reportAvailable && this.post({
            type: "navigate",
            location,
            documentVersion: this.documentVersion
        });
    }

    requestPdf(functionId) {
        return this.reportAvailable && this.post({
            type: "request-export-pdf",
            functionId,
            documentVersion: this.documentVersion
        });
    }

    /** Contesta una solicitud `export-pdf`; sin archivo, informa el error. */
    answerPdf({ requestId, documentVersion }, pdf) {
        const ticket = { requestId, documentVersion };

        return (pdf != null && this.post({ type: "pdf", ...ticket, pdf })) ||
            this.post({ type: "pdf-error", ...ticket });
    }

    post(message) {
        if (!this.vscodeApi) {
            return false;
        }

        try {
            this.vscodeApi.postMessage(createVisualizationMessage(WebviewMode.REPORT, WebviewDirection.REQUEST, message));
            return true;
        } catch { return false; }
    }
}

export const complexityReportBridge =
    new ComplexityReportBridge();
