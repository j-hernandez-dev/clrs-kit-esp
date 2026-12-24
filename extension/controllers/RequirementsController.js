import {
    ApplicationError,
    applicationFailure,
    applicationSuccess,
    requirePort
} from "../../src/api/shared/application.js";
import { createRequirementSpecification, createSpecificationMarkdown } from "../../src/api/host/requirements.js";
import { PdfExport } from "./PdfExport.js";

const IGNORED = applicationSuccess({ ignored: true });
const EXPORTED = "Especificación exportada correctamente.";

/**
 * Una sola ventana, que muestra el proyecto del documento con que se abrió y
 * se actualiza cuando cambia alguno de sus archivos.
 */
export class RequirementsController {
    #panel = null;
    /** @type {import("../adapters/VSCodeRequirementsHost.js").RequirementSession|null} */
    #session = null;
    #resources = [];
    #isReady = false;
    #openedAt = 0;
    #pendingUpdate = null;
    #request = null;
    // Cada publicación numera sus destinos; los de una anterior no valen.
    #revision = 0;
    #locations = [];
    #published = null;
    // Lo que se está mostrando, si se puede exportar.
    #exportable = null;
    #isSavingMarkdown = false;

    constructor({
        host, presenter, projectService, changeMonitor, capabilities, product, updateDelay = 300,
        performanceMonitor = null, developerLogger = console
    }) {
        this.host = requirePort(host, "requirementsHost", [
            "getActiveSession", "describe", "findSavedCopy", "onDidMove", "createPanel", "titleOf", "schedule", "revealLocation",
            "savePdf", "saveMarkdown"
        ]);
        this.presenter = requirePort(presenter, "notificationPresenter", ["present", "info"]);
        this.projectService = requirePort(projectService, "requirementProjectService", ["load"]);
        this.changeMonitor = requirePort(changeMonitor, "requirementChangeMonitor", ["onDidChange"]);
        // Nombre y versión de la extensión, para el encabezado del PDF.
        this.product = product;
        this.pdfExport = new PdfExport({
            capabilities: requirePort(capabilities, "workspaceCapabilities", ["check", "require"]),
            presenter,
            failureMessage: "No se pudo generar el PDF de la especificación.",
            successMessage: EXPORTED
        });
        this.updateDelay = updateDelay;
        this.performanceMonitor = performanceMonitor;
        this.developerLogger = developerLogger;
    }

    /** Desde la propia ventana no hay un documento activo: se conserva el suyo. */
    async open(context) {
        const session = this.host.getActiveSession() ?? this.#session;

        if (session == null) {
            return this.#presentFailure(ApplicationError.noActiveDocument());
        }

        const reused = this.#panel != null;
        this.#session = session;

        if (reused) {
            this.#panel.reveal();
        } else {
            this.#createPanel(context);
        }

        await this.refresh();

        return applicationSuccess({ panel: this.#panel, reused });
    }

    /** Reúne el proyecto y lo publica si cambió. Sin efecto hasta que la vista está lista. */
    async refresh() {
        const panel = this.#panel;

        if (panel == null || !this.#isReady) {
            return false;
        }

        this.#cancelUpdate();
        const request = {};
        this.#request = request;
        const { message, locations, root } = await this.#load();

        if (this.#request !== request) {
            return false;
        }

        this.#request = null;
        // Con el mismo contenido, los destinos conservan su número.
        this.#locations = locations;
        const content = JSON.stringify(message);

        if (content === this.#published) {
            return false;
        }

        const { specification } = message;

        this.#published = content;
        this.#revision += 1;
        this.#exportable = specification?.requirements.length > 0 ? { specification, root } : null;

        if (specification != null) {
            panel.setTitle(this.host.titleOf(specification.title));
        }

        return panel.postMessage({ ...message, revision: this.#revision });
    }

    async handleMessage(message, panel) {
        if (panel == null || panel !== this.#panel) {
            return IGNORED;
        }

        if (message.type === "ready") {
            this.#recordReady();
            // Una vista nueva no conoce lo que ya se publicó.
            this.#published = null;
            await this.refresh();

            return applicationSuccess({ ready: true });
        }

        // Lleva el identificador de su petición, y puede llegar después de otra publicación.
        if (message.type === "pdf" || message.type === "pdf-error") {
            return this.pdfExport.finish(message, panel);
        }

        if (message.revision !== this.#revision) {
            return IGNORED;
        }

        if (message.type === "request-export-pdf") {
            return this.#exportPdf(panel);
        }

        if (message.type === "request-export-markdown") {
            return this.#exportMarkdown(panel);
        }

        const location = this.#locations[message.target];

        if (message.type !== "open-target" || location == null) {
            return IGNORED;
        }

        try {
            return applicationSuccess({ opened: await this.host.revealLocation(this.#session, location) });
        } catch (error) {
            return this.#presentFailure(error);
        }
    }

    dispose() {
        const panel = this.#panel;

        this.#forget();
        panel?.dispose();
    }

    async #exportPdf(panel) {
        const denied = this.pdfExport.checkPermission();

        if (denied) {
            return denied;
        }

        if (this.#exportable == null) {
            return IGNORED;
        }

        const target = this.#createTarget(panel);

        return this.pdfExport.request({
            panel,
            version: { revision: this.#revision },
            content: { product: this.product },
            isCurrent: target.isCurrent,
            save: pdf => this.host.savePdf(pdf, target)
        });
    }

    /** Es sólo texto: lo escribe la extensión con lo que ya publicó. */
    async #exportMarkdown(panel) {
        const denied = this.pdfExport.checkPermission();

        if (denied) {
            return denied;
        }

        if (this.#exportable == null || this.#isSavingMarkdown) {
            return IGNORED;
        }

        this.#isSavingMarkdown = true;

        try {
            const markdown = createSpecificationMarkdown(this.#exportable.specification);
            const saved = await this.host.saveMarkdown(markdown, this.#createTarget(panel));

            if (saved) {
                this.presenter.info(EXPORTED);
            }

            return applicationSuccess({ saved });
        } catch (error) {
            return this.#presentFailure(error);
        } finally {
            this.#isSavingMarkdown = false;
        }
    }

    /** Dónde proponer el archivo, y si la ventana que lo pidió sigue ahí. */
    #createTarget(panel) {
        const { specification, root } = this.#exportable;

        return { session: this.#session, title: specification.title, root, isCurrent: () => this.#panel === panel };
    }

    async #load() {
        const unavailable = reason => ({ message: { type: "requirements-error", reason }, locations: [], root: null });
        let document = this.host.describe(this.#session);

        if (document == null) {
            const saved = this.host.findSavedCopy(this.#session);

            if (saved == null) {
                return unavailable("closed");
            }

            this.#session = saved;
            document = this.host.describe(saved);
        }

        try {
            const project = await this.projectService.load(document);
            const { specification, locations } = createRequirementSpecification(project);

            return { message: { type: "requirements", specification }, locations, root: project.root };
        } catch (error) {
            this.developerLogger.error("Error loading CLRS requirements:", error);

            return unavailable("unreadable");
        }
    }

    /** Lo que se está cargando ya es antiguo; se espera a que terminen los cambios. */
    #scheduleUpdate() {
        this.#cancelUpdate();
        this.#pendingUpdate = this.host.schedule(() => void this.refresh(), this.updateDelay);
    }

    #cancelUpdate() {
        this.#pendingUpdate?.dispose();
        this.#pendingUpdate = null;
        this.#request = null;
    }

    #recordReady() {
        if (!this.#isReady) {
            this.performanceMonitor?.record("webview.requirements.ready", this.performanceMonitor.now() - this.#openedAt);
        }

        this.#isReady = true;
    }

    #createPanel(context) {
        this.#openedAt = this.performanceMonitor?.now() ?? 0;
        const panel = this.host.createPanel(context);

        this.#panel = panel;
        this.#resources = [
            panel.onMessage(message => this.handleMessage(message, panel)),
            panel.onDispose(() => {
                if (this.#panel === panel) {
                    this.#forget();
                }
            }),
            this.changeMonitor.onDidChange(() => this.#scheduleUpdate()),
            this.host.onDidMove(() => this.#session, session => {
                this.#session = session;
                this.#scheduleUpdate();
            })
        ];
    }

    #forget() {
        this.#panel = null;
        this.#session = null;
        this.#isReady = false;
        this.#locations = [];
        this.#published = null;
        this.#exportable = null;
        this.pdfExport.cancel();
        this.#cancelUpdate();

        for (const resource of this.#resources.splice(0)) {
            resource.dispose();
        }
    }

    #presentFailure(error) {
        const result = applicationFailure(error);

        this.presenter.present(result);
        return result;
    }
}
