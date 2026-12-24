import { randomUUID } from "node:crypto";

import { ApplicationError, applicationFailure, applicationSuccess } from "../../src/api/shared/application.js";
import { decodeGeneratedPdf } from "../security/GeneratedPdf.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

const TIMEOUT_MS = 60_000;

/**
 * Exportación de un PDF que genera la vista: el Host se lo pide, comprueba el
 * archivo que recibe y lo guarda. Sólo hay una a la vez, y cada petición lleva
 * un identificador de un solo uso.
 */
export class PdfExport {
    #ticket = null;
    #isSaving = false;

    constructor({ capabilities, presenter, failureMessage, successMessage }) {
        this.capabilities = capabilities;
        this.presenter = presenter;
        this.failureMessage = failureMessage;
        this.successMessage = successMessage;
    }

    /** Presenta el motivo si no se permite escribir archivos; si no, null. */
    checkPermission() {
        const denied = this.capabilities.check(WorkspaceCapability.WRITE_FILES);

        return denied ? this.#presentFailure(denied) : null;
    }

    /**
     * @param {{
     *   panel: object, version: object, content: object,
     *   isCurrent: () => boolean, save: (pdf: Buffer, isCurrent: () => boolean) => Promise<boolean>
     * }} request
     *   `version` identifica lo que se exporta, y la vista debe devolverlo;
     *   `content` es lo demás que necesita. `isCurrent` indica si la ventana
     *   sigue siendo la que lo pidió.
     */
    async request({ panel, version, content, isCurrent, save }) {
        if (this.#isSaving || (this.#ticket != null && this.#ticket.expiresAt > Date.now())) {
            return applicationSuccess({ requested: false });
        }

        const ticket = { panel, version, isCurrent, save, requestId: randomUUID(), expiresAt: Date.now() + TIMEOUT_MS };
        this.#ticket = ticket;
        const release = () => {
            if (this.#ticket === ticket) {
                this.#ticket = null;
            }
        };

        try {
            const posted = await panel.postMessage({
                type: "export-pdf", requestId: ticket.requestId, ...version, ...content
            });

            if (posted === false) {
                release();
            }

            return applicationSuccess({ requested: posted !== false });
        } catch (error) {
            release();
            return this.#presentFailure(error);
        }
    }

    /** Recibe `pdf` o `pdf-error`. Un mensaje que no corresponde a la petición no hace nada. */
    async finish(message, panel) {
        const ticket = this.#ticket;

        if (ticket == null || ticket.panel !== panel || message.requestId !== ticket.requestId ||
            !Object.entries(ticket.version).every(([key, value]) => message[key] === value)) {
            return applicationSuccess({ ignored: true });
        }

        this.#ticket = null;

        // El PDF describe la versión que se pidió: una edición posterior no lo invalida.
        if (ticket.expiresAt <= Date.now() || !ticket.isCurrent()) {
            return applicationSuccess({ ignored: true });
        }

        if (message.type === "pdf-error") {
            return this.#presentFailure(ApplicationError.invalidRequest(this.failureMessage));
        }

        try {
            this.capabilities.require(WorkspaceCapability.WRITE_FILES);
            const pdf = decodeGeneratedPdf(message.pdf);
            this.#isSaving = true;
            const saved = await ticket.save(pdf, ticket.isCurrent);

            if (saved) {
                this.presenter.info(this.successMessage);
            }

            return applicationSuccess({ saved });
        } catch (error) {
            return this.#presentFailure(error);
        } finally {
            this.#isSaving = false;
        }
    }

    cancel() {
        this.#ticket = null;
    }

    #presentFailure(error) {
        const result = applicationFailure(error);

        this.presenter.present(result);
        return result;
    }
}
