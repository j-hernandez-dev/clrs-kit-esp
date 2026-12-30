import { requireObject, requirePort } from "../../src/api/shared/application.js";
import { formatDeveloperError } from "../../src/api/shared/diagnostics.js";
import { describeRequirementDocument, isRequirementDocument } from "../adapters/RequirementDocuments.js";
import { createVSCodeDiagnostic } from "../adapters/VSCodeDiagnostics.js";

/**
 * Publica los avisos de los requisitos en los documentos abiertos. Van aparte
 * de los diagnósticos del programa porque dependen de todo el proyecto: un
 * cambio en un archivo puede resolver o causar un aviso en otro.
 */
export class CLRSRequirementDiagnosticsProvider {
    #subscriptions = [];
    #timer = null;
    // La carga en curso; una nueva o un cambio posterior la deja sin efecto.
    #request = null;
    #disposed = false;

    constructor({
        vscodeApi, projectService, changeMonitor, languageId, debounceMs = 300, developerLogger = console
    }) {
        this.vscode = requireObject(vscodeApi, "vscodeApi");
        this.projectService = requirePort(projectService, "requirementProjectService", [
            "identify", "read", "load"
        ]);
        this.changeMonitor = requirePort(changeMonitor, "requirementChangeMonitor", ["onDidChange"]);
        this.languageId = languageId;
        this.debounceMs = debounceMs;
        this.developerLogger = developerLogger;
        this.collection = this.vscode.languages.createDiagnosticCollection("clrs-requisitos");
    }

    start() {
        this.#subscriptions.push(
            this.changeMonitor.onDidChange(() => this.schedule()),
            this.vscode.workspace.onDidCloseTextDocument(({ uri }) => this.collection.delete(uri))
        );
        this.schedule();

        return this;
    }

    schedule() {
        this.#cancel();

        if (!this.#disposed) {
            this.#timer = setTimeout(() => void this.refresh(), this.debounceMs);
        }
    }

    /** Actualiza todos los documentos abiertos. Devuelve false si otra carga la sustituyó. */
    async refresh() {
        this.#cancel();
        const request = {};
        this.#request = request;
        const pending = this.#findDocuments();

        while (pending.length > 0) {
            const [current] = pending;
            let project = null;

            try {
                project = await this.projectService.load(current.source);
            } catch (error) {
                this.developerLogger.error(formatDeveloperError(error));
            }

            if (this.#disposed || this.#request !== request) {
                return false;
            }

            // Con `#proyecto`, la misma carga sirve a todos sus archivos. Sin
            // él, cada documento ve sólo los que incluye.
            const members = new Set(project?.isDeclared ? project.files.map(({ sourceId }) => sourceId) : []);

            for (const item of pending.splice(0)) {
                if (item === current || members.has(item.sourceId)) {
                    this.#publish(item, project);
                } else {
                    pending.push(item);
                }
            }
        }

        return true;
    }

    dispose() {
        this.#disposed = true;
        this.#cancel();

        for (const subscription of this.#subscriptions.splice(0).reverse()) {
            subscription.dispose();
        }

        this.collection.dispose();
    }

    /** Los documentos abiertos que tratan de requisitos; los demás se limpian. */
    #findDocuments() {
        const documents = [];

        for (const document of this.vscode.workspace.textDocuments ?? []) {
            if (!isRequirementDocument(document, this.languageId) || document.isClosed === true) {
                continue;
            }

            const source = describeRequirementDocument(document);

            try {
                if (this.projectService.read(source).hasRequirements) {
                    documents.push({ document, source, sourceId: this.projectService.identify(source) });
                    continue;
                }
            } catch (error) {
                this.developerLogger.error(formatDeveloperError(error));
            }

            this.collection.delete(document.uri);
        }

        return documents;
    }

    #publish({ document, sourceId }, project) {
        const warnings = (project?.warnings ?? []).filter(({ location }) => (location.sourceId ?? null) === sourceId);

        this.collection.set(
            document.uri,
            warnings.map(warning => createVSCodeDiagnostic(this.vscode, document, warning))
        );
    }

    #cancel() {
        clearTimeout(this.#timer);
        this.#timer = null;
        this.#request = null;
    }
}
