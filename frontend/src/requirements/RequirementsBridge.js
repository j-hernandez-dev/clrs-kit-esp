import {
    createVisualizationMessage, decodeVisualizationMessage, WebviewDirection, WebviewMode
} from "../../../src/api/shared/webview.js";
import { isWebviewHostEvent } from "../extension/WebviewHostEvents.js";

/** Canal de la ventana de requisitos con la extensión. */
export class RequirementsBridge {
    #eventTarget;
    #acquireApi;
    #api;
    #revision = 0;

    constructor({ eventTarget = globalThis.window, acquireVsCodeApi = globalThis.acquireVsCodeApi } = {}) {
        this.#eventTarget = eventTarget;
        this.#acquireApi = acquireVsCodeApi;
    }

    /** @param {(message: object) => void} listener @returns {() => void} */
    connect(listener) {
        // VS Code sólo entrega su API una vez.
        this.#api ??= this.#acquireApi?.() ?? null;

        const receive = event => {
            if (!isWebviewHostEvent(event, this.#eventTarget)) {
                return;
            }

            let message;

            try {
                message = decodeVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.RESPONSE, event.data);
            } catch {
                return;
            }

            // Una petición de PDF se refiere a lo que ya se publicó.
            if (message.type === "export-pdf" ? message.revision === this.#revision : message.revision > this.#revision) {
                this.#revision = message.revision;
                listener(message);
            }
        };

        this.#eventTarget?.addEventListener("message", receive);
        this.#post({ type: "ready" });

        return () => this.#eventTarget?.removeEventListener("message", receive);
    }

    /** Abre en el editor un destino de la última publicación. */
    openTarget(target) {
        return this.#post({ type: "open-target", target, revision: this.#revision });
    }

    /** Pide el PDF de la última publicación con esos filtros. */
    requestPdf(filters) {
        return this.#post({ type: "request-export-pdf", revision: this.#revision, filters });
    }

    /** El texto lo escribe y lo guarda la extensión. */
    requestMarkdown(filters) {
        return this.#post({ type: "request-export-markdown", revision: this.#revision, filters });
    }

    /** Contesta una solicitud `export-pdf`; sin archivo, informa el error. */
    answerPdf({ requestId, revision }, pdf) {
        const ticket = { requestId, revision };

        return (pdf != null && this.#post({ type: "pdf", ...ticket, pdf })) || this.#post({ type: "pdf-error", ...ticket });
    }

    #post(message) {
        if (this.#api == null) {
            return false;
        }

        try {
            this.#api.postMessage(createVisualizationMessage(WebviewMode.REQUIREMENTS, WebviewDirection.REQUEST, message));
            return true;
        } catch {
            // Por ejemplo, un PDF que supera el tamaño admitido.
            return false;
        }
    }
}

export const requirementsBridge = new RequirementsBridge();
