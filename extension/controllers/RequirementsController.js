import {
    ApplicationError,
    applicationFailure,
    applicationSuccess,
    requirePort
} from "../../src/api/shared/application.js";
import { createRequirementSpecification, createSpecificationMarkdown, filterSpecification } from "../../src/api/host/requirements.js";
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
    // Numera los proyectos que ha mostrado la ventana: los filtros son de uno.
    #project = { identity: null, number: 0 };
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

    /**
     * Desde la propia ventana no hay un documento activo: se conserva el suyo.
     *
     * @param {any} [uri] el documento del botón que se pulsó
     */
    async open(context, uri = null) {
        const session = this.host.getActiveSession(uri) ?? this.#session;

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
        const { message, locations, root, identity, documentName } = await this.#load();

        if (this.#request !== request) {
            return false;
        }

        this.#request = null;
        // Con el mismo contenido, los destinos conservan su número.
        this.#locations = locations;

        if (message.specification != null) {
            message.project = this.#numberProject(identity);
            // La ventana puede pasar a otro archivo del mismo proyecto.
            panel.setTitle(this.host.titleOf(documentName));
        }

        const content = JSON.stringify(message);

        if (content === this.#published) {
            return false;
        }

        const { specification } = message;

        this.#published = content;
        this.#revision += 1;
        this.#exportable = specification?.requirements.length > 0 ? { specification, root } : null;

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
            return this.#exportPdf(panel, message.filters);
        }

        if (message.type === "request-export-markdown") {
            return this.#exportMarkdown(panel, message.filters);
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

    async #exportPdf(panel, filters) {
        const denied = this.pdfExport.checkPermission();

        if (denied) {
            return denied;
        }

        const selection = this.#select(filters);

        if (selection == null) {
            return IGNORED;
        }

        const target = this.#createTarget(panel, selection);

        return this.pdfExport.request({
            panel,
            version: { revision: this.#revision },
            content: { product: this.product, filters },
            isCurrent: target.isCurrent,
            save: pdf => this.host.savePdf(pdf, target)
        });
    }

    /** Es sólo texto: lo escribe la extensión con lo que ya publicó. */
    async #exportMarkdown(panel, filters) {
        const denied = this.pdfExport.checkPermission();

        if (denied) {
            return denied;
        }

        const selection = this.#select(filters);

        if (selection == null || this.#isSavingMarkdown) {
            return IGNORED;
        }

        this.#isSavingMarkdown = true;

        try {
            const markdown = createSpecificationMarkdown(selection);
            const saved = await this.host.saveMarkdown(markdown, this.#createTarget(panel, selection));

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
    #createTarget(panel, { title, filtering }) {
        return {
            session: this.#session, title, root: this.#exportable.root, isFiltered: filtering != null,
            isCurrent: () => this.#panel === panel
        };
    }

    /** Lo publicado con los filtros de la ventana; null si no queda nada que exportar. */
    #select(filters) {
        const selection = this.#exportable && filterSpecification(this.#exportable.specification, filters);

        return selection?.requirements.length > 0 ? selection : null;
    }

    /** Sin `#proyecto`, el proyecto es el documento con lo que incluye. */
    #numberProject(identity) {
        if (identity !== this.#project.identity) {
            this.#project = { identity, number: this.#project.number + 1 };
        }

        return this.#project.number;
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

            const identity = project.root ?? document.sourcePath ?? document.documentName;

            return {
                message: { type: "requirements", specification }, locations, root: project.root, identity, documentName: document.documentName
            };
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
        const panel = this.host.createPanel(context, this.host.titleOf(this.host.describe(this.#session)?.documentName ?? ""));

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
