import { canonicalSource } from "../language/linking/IncludeHeader.js";
import { loadRequirementProject } from "./RequirementProjectLoader.js";
import { RequirementSourceCache } from "./RequirementSource.js";

/**
 * Proyectos de requisitos de los documentos del editor. Comparte entre cargas
 * los archivos que no han cambiado.
 *
 * @typedef {{ sourceCode: string|null, documentName: string, sourcePath: string|null }} RequirementDocument
 *   `sourceCode` es null si el documento ya no está abierto: se lee del disco.
 */
export class RequirementProjectService {
    #resolver;
    #sources = new RequirementSourceCache();

    /** @param {{ sourceResolver: import("../language/linking/SourceResolver.js").SourceResolver }} options */
    constructor({ sourceResolver }) {
        this.#resolver = sourceResolver;
    }

    /**
     * Identidad del archivo de un documento: el `sourceId` de sus ubicaciones.
     *
     * @param {RequirementDocument} document
     * @returns {string|null}
     */
    identify({ sourcePath }) {
        return sourcePath == null ? null : canonicalSource(this.#resolver, sourcePath);
    }

    /**
     * El documento con sus comentarios leídos, sin cargar el proyecto.
     *
     * @param {RequirementDocument} document
     */
    read(document) {
        return this.#sources.read(this.identify(document), document.sourceCode);
    }

    /**
     * Falla si el documento está cerrado, su archivo ya no existe y tampoco
     * queda el proyecto que lo contenía.
     *
     * @param {RequirementDocument} document
     */
    load(document) {
        return loadRequirementProject({ ...document, resolver: this.#resolver, sources: this.#sources });
    }
}
