import { applicationSuccess } from "../../src/api/shared/application.js";
import { getPublicMessage } from "../../src/api/shared/diagnostics.js";
import { MAX_DIAGRAM_SOURCE_UNITS } from "../../src/api/shared/webview.js";
import { isDocumentAnalysisCancelled } from "../../src/api/host/language.js";
import { DiagramEditingError } from "../../src/api/host/visualization.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";

const MAXIMUM_MESSAGE = 4096;
const SUCCESS = Object.freeze({
    "insert-node": "Figura insertada en el código fuente.",
    "create-function": "Función creada en el código fuente.",
    "create-structure": "Estructura creada en el código fuente.",
    "delete-node": "Figura eliminada del código fuente.",
    "update-node": "Figura actualizada en el código fuente."
});

/**
 * Las ediciones que pide la vista. Se aplica una cada vez y todas reciben
 * respuesta: el formulario espera por ella.
 */
export class DiagramEditRequests {
    #inFlight = null;

    constructor({ host, capabilities, presenter, projection, readTree, editingService, presentFailure }) {
        this.host = host;
        this.capabilities = capabilities;
        this.presenter = presenter;
        this.projection = projection;
        this.readTree = readTree;
        this.editingService = editingService;
        this.presentFailure = presentFailure;
    }

    async handle(binding, { requestId, expectedDocumentVersion, intent }) {
        const lease = {};

        try {
            this.capabilities.require(WorkspaceCapability.EDIT_DIAGRAM_SOURCE);

            if (this.#inFlight?.binding === binding) {
                throw DiagramEditingError.invalidIntent("Ya hay una edición del diagrama en curso.");
            }

            this.#inFlight = Object.assign(lease, { binding });

            const { operation, edits } = await this.#apply(binding, expectedDocumentVersion, intent);

            await binding.post({ type: "diagram-edit-result", requestId, ok: true, operation });

            // Aceptar sin cambiar nada sólo cierra el formulario.
            if (edits.length > 0) { this.presenter.info(SUCCESS[operation]); }

            return applicationSuccess({ applied: edits.length > 0, operation });
        } catch (error) {
            return this.reject(binding, requestId, isDocumentAnalysisCancelled(error) ? DiagramEditingError.staleDocument() : error);
        } finally {
            if (this.#inFlight === lease) { this.#inFlight = null; }
        }
    }

    /** El formulario sigue abierto con lo escrito y dice por qué no se aplicó. */
    async reject(binding, requestId, error) {
        await binding.post({
            type: "diagram-edit-result", requestId, ok: false, code: error?.code ?? null, error: describeFailure(error)
        });

        return this.presentFailure(error, "Edición del diagrama");
    }

    async #apply(binding, expectedDocumentVersion, intent) {
        const { document } = binding;

        if (binding.version !== expectedDocumentVersion) { throw DiagramEditingError.staleDocument(); }

        const source = document.getSource();

        if (source.length > MAX_DIAGRAM_SOURCE_UNITS) {
            throw DiagramEditingError.invalidIntent("La fuente supera el límite del diagramador.");
        }

        const capture = await this.projection.read(document, source);
        const { sources, complete } = this.editingService.prepare(capture, { expectedDocumentVersion, intent });
        const plan = complete(await Promise.all(sources.map(({ sourceCode, isFragment }) => this.readTree(sourceCode, { isFragment }))));

        if (!binding.isCurrent || document.document !== capture.rawDocument || binding.version !== capture.documentVersion) {
            throw DiagramEditingError.staleDocument();
        }

        if (plan.edits.length > 0 && !await this.host.applySourceEdits(document, plan)) {
            // Con la revisión intacta, quien no quiso fue VS Code.
            throw binding.version === expectedDocumentVersion ? DiagramEditingError.applyFailed() : DiagramEditingError.staleDocument();
        }

        return plan;
    }
}

/** El motivo y sus detalles, como los da el aviso de VS Code. */
function describeFailure(error) {
    const details = (error?.diagnostics ?? []).map(({ message }) => message).filter(Boolean);

    return [getPublicMessage(error), ...details].join(" ").slice(0, MAXIMUM_MESSAGE);
}
