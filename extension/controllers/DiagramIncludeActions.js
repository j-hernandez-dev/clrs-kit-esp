import { applicationSuccess } from "../../src/api/shared/application.js";
import { createIncludeSpecifier, isDocumentAnalysisCancelled, resolveIncludedSource, scanIncludeHeader } from "../../src/api/host/language.js";
import { DiagramEditingError, planIncludeAddition, planIncludeRemoval } from "../../src/api/host/visualization.js";
import { LIBRARY_MODULE_NAMES } from "../../src/api/shared/standard-library.js";
import { isLibraryPath } from "../../src/api/shared/syntax.js";
import { WorkspaceCapability } from "../security/WorkspaceCapabilities.js";
import { ignoreRequest } from "./DiagramBinding.js";
import { DiagramIncludeTrail } from "./DiagramIncludeTrail.js";

/**
 * El panel Inclusiones: agregar y quitar bibliotecas o archivos de la cabecera, y
 * pasar a otro archivo y volver por la ruta recorrida.
 */
export class DiagramIncludeActions {
    #isAdding = false;

    /** `showDocument` enlaza el panel con otro documento. */
    constructor({ host, capabilities, presenter, projection, sourceResolver, showDocument, presentFailure }) {
        this.host = host;
        this.capabilities = capabilities;
        this.presenter = presenter;
        this.projection = projection;
        this.sourceResolver = sourceResolver;
        this.showDocument = showDocument;
        this.presentFailure = presentFailure;
        this.trail = new DiagramIncludeTrail(sourceResolver);
    }

    /** Elige una biblioteca o un archivo y lo agrega al final de la cabecera. */
    async add(binding) {
        if (this.#isAdding) { return ignoreRequest("in-flight"); }

        this.#isAdding = true;

        return this.#attempt(async () => {
            const { document } = binding;

            this.#requireEditable(document);

            const picked = await this.#pick(binding);

            if (picked == null) { return applicationSuccess({ added: false }); }
            // El diálogo pudo quedar abierto mientras el panel cambiaba.
            if (!binding.isCurrent) { return ignoreRequest("stale-document"); }

            const sourceCode = document.getSource();
            const { path, name } = picked.library == null
                ? this.#describeFile(document, sourceCode, picked.file)
                : describeLibrary(sourceCode, picked.library);

            this.capabilities.require(WorkspaceCapability.EDIT_DIAGRAM_SOURCE);
            await this.#apply(document, planIncludeAddition({ sourceCode, path, documentVersion: document.version }));
            this.presenter.info(`Se incluyó «${name}».`);

            return applicationSuccess({ added: true, path });
        }).finally(() => { this.#isAdding = false; });
    }

    async remove({ document }, { index, path }) {
        return this.#attempt(async () => {
            this.#requireEditable(document);
            await this.#apply(document, planIncludeRemoval({
                sourceCode: document.getSource(), index, path, documentVersion: document.version
            }));

            return applicationSuccess({ removed: true, path });
        });
    }

    /** Abre el archivo incluido y pasa a mostrar su diagrama en este panel. */
    async open(binding, { index, path }) {
        return this.#attempt(async () => {
            const { document } = binding;

            if (isLibraryPath(path)) { throw DiagramEditingError.includeNotAllowed("library", path); }
            this.#requireFile(document);

            // La vista solo elige entre lo que está escrito en la cabecera.
            if (scanIncludeHeader(document.getSource())[index]?.path !== path) { throw DiagramEditingError.staleDocument(); }

            const sourceId = this.#resolve(document, path);

            if (sourceId == null) { throw DiagramEditingError.includeNotAllowed("missing", path); }

            return this.#show(binding, sourceId, next => {
                if (next.documentUri !== document.documentUri) { this.trail.push(next); }
            });
        });
    }

    /** Vuelve a un archivo anterior de la ruta de migas; null si la ruta ya no lo tiene. */
    async returnTo(binding, step) {
        const entry = this.trail.findPrevious(step);

        return entry == null ? null : this.#attempt(() =>
            this.#show(binding, entry.sourceId, next => this.trail.returnTo(step, next)));
    }

    async #show(binding, sourceId, updateTrail) {
        const next = await this.host.openIncludedDocument(binding.document, sourceId);

        // El archivo que se deja puede estar cerrado: basta con que se siga viendo.
        if (!binding.isShown) { return ignoreRequest("stale-document"); }

        updateTrail(next);
        if (next.documentUri !== binding.document.documentUri) { this.showDocument(next); }

        return applicationSuccess({ opened: true, document: next });
    }

    /**
     * La biblioteca o el archivo elegido, o null si se canceló. Si el
     * documento ya incluye todas las bibliotecas, pasa directo a los archivos.
     */
    async #pick(binding) {
        const { document } = binding;
        const included = new Set(scanIncludeHeader(document.getSource()).map(include => include.path));
        const libraries = LIBRARY_MODULE_NAMES.filter(library => !included.has(library));

        if (libraries.length > 0) {
            const choice = await this.host.pickIncludeKind(document, libraries);

            if (choice == null || choice.library != null) { return choice; }
            if (!binding.isCurrent) { return null; }
        }

        // Las bibliotecas sirven sin guardar; los archivos necesitan una carpeta.
        this.#requireFile(document);

        const file = await this.host.pickIncludeFile(document);

        return file == null ? null : { library: null, file };
    }

    #describeFile(document, sourceCode, file) {
        const name = file.slice(Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1);
        const { problem, specifier, sourceId } = createIncludeSpecifier(this.sourceResolver, document.filePath, file);

        if (problem) { throw DiagramEditingError.includeNotAllowed(problem, name); }

        if (this.projection.read(document, sourceCode).includes.includes.some(({ path }) => this.#resolve(document, path) === sourceId)) {
            throw DiagramEditingError.includeNotAllowed("duplicate", name);
        }

        return { path: specifier, name };
    }

    #resolve(document, path) {
        return resolveIncludedSource(this.sourceResolver, document.filePath, path);
    }

    async #apply(document, plan) {
        if (await this.host.applySourceEdits(document, plan) !== true) { throw DiagramEditingError.staleDocument(); }
    }

    #requireEditable(document) {
        this.capabilities.require(WorkspaceCapability.EDIT_DIAGRAM_SOURCE);
        requireWholeDocument(document);
    }

    /** La ruta de un archivo se escribe desde la carpeta del documento. */
    #requireFile(document) {
        requireWholeDocument(document);

        if (this.sourceResolver == null || document.document?.isUntitled === true || !document.filePath) {
            throw DiagramEditingError.includeNotAllowed("unsaved");
        }
    }

    async #attempt(action) {
        try {
            return await action();
        } catch (error) {
            return this.presentFailure(
                isDocumentAnalysisCancelled(error) ? DiagramEditingError.staleDocument() : error, "Inclusiones");
        }
    }
}

/** Un fragmento no tiene cabecera propia. */
function requireWholeDocument(document) {
    if (document.isWholeDocument?.() === false) { throw DiagramEditingError.includeNotAllowed("fragment"); }
}

/** El documento pudo cambiar mientras se elegía la biblioteca. */
function describeLibrary(sourceCode, library) {
    if (scanIncludeHeader(sourceCode).some(include => include.path === library)) {
        throw DiagramEditingError.includeNotAllowed("duplicate", library);
    }

    return { path: library, name: library };
}
