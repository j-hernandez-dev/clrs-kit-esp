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
            this.reportAvailable = message.type === "complexity-report";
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
