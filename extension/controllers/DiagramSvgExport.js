import { randomUUID } from "node:crypto";
import { ApplicationError, applicationSuccess } from "../../src/api/shared/application.js";
import { assertStandaloneDiagramSvg } from "../security/StandaloneDiagramSvg.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

const TIMEOUT_MS = 30_000;
const TITLE = "Error al exportar";
const FAILURES = Object.freeze({
    "too-large": "El diagrama es demasiado grande para un solo archivo. Elige una función en «Flujo visible» y expórtala por separado."
});

/**
 * La exportación como SVG. El dibujo lo hace la vista: cada petición lleva un
 * resguardo de un solo uso, que caduca y sólo vale para la revisión que se pidió.
 */
export class DiagramSvgExport {
    #ticket = null;
    #isSaving = false;

    constructor({ host, capabilities, presenter, presentFailure }) {
        this.host = host;
        this.capabilities = capabilities;
        this.presenter = presenter;
        this.presentFailure = presentFailure;
    }

    async request(binding) {
        const denied = this.capabilities.check(WorkspaceCapability.WRITE_FILES);

        if (denied) { return this.presentFailure(denied); }

        if (!binding?.isCurrent) {
            return this.presentFailure(ApplicationError.invalidRequest("No hay ningún diagrama abierto."));
        }

        if (this.#isSaving || this.#isPending()) { return applicationSuccess({ requested: false }); }

        const ticket = { binding, documentVersion: binding.version, requestId: randomUUID(), expiresAt: Date.now() + TIMEOUT_MS };
        let posted = false;

        this.#ticket = ticket;
        try {
            posted = await binding.post({
                type: "export-svg", requestId: ticket.requestId, documentVersion: ticket.documentVersion
            }) !== false;
        } catch (error) {
            return this.presentFailure(error, TITLE);
        } finally {
            if (!posted && this.#ticket === ticket) { this.#ticket = null; }
        }

        return applicationSuccess({ requested: posted });
    }

    /** Lo que responde la vista: el archivo o por qué no lo hay. */
    async finish(binding, { type, requestId, documentVersion, svg, reason }) {
        const ticket = this.#ticket;

        if (ticket?.binding !== binding || requestId !== ticket.requestId || documentVersion !== ticket.documentVersion) {
            return applicationSuccess({ ignored: true });
        }

        const isCurrent = () => binding.isCurrent && binding.version === ticket.documentVersion;

        this.#ticket = null;
        if (ticket.expiresAt <= Date.now() || !isCurrent()) { return applicationSuccess({ ignored: true }); }

        if (type === "svg-error") {
            return this.presentFailure(ApplicationError.invalidRequest(
                FAILURES[reason] ?? "No hay un diagrama renderizado para la revisión actual."), TITLE);
        }

        try {
            this.capabilities.require(WorkspaceCapability.WRITE_FILES);
            assertStandaloneDiagramSvg(svg);
            this.#isSaving = true;

            const saved = await this.host.saveSvg(svg, { isCurrent });

            if (saved) { this.presenter.info("Diagrama exportado correctamente."); }

            return applicationSuccess({ saved });
        } catch (error) {
            return this.presentFailure(error, TITLE);
        } finally {
            this.#isSaving = false;
        }
    }

    /** Un resguardo de otro enlace o de otra revisión ya no impide pedir el siguiente. */
    #isPending() {
        const { binding, documentVersion, expiresAt } = this.#ticket ?? {};

        return binding?.isCurrent === true && binding.version === documentVersion && expiresAt > Date.now();
    }
}
