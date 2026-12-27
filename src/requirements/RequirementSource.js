import { createTargetLocator } from "./LinkTargets.js";
import { readRequirementComments } from "./RequirementCommentReader.js";

const MAX_SOURCES = 20000;

/** El texto de un archivo con sus comentarios ya leídos. */
export class RequirementSource {
    #locateTarget = null;

    /** @param {string} text */
    constructor(text) {
        this.text = text;
        this.comments = readRequirementComments(text);
    }

    /** Indica si algún comentario trata de requisitos, aunque esté mal escrito. */
    get hasRequirements() {
        const { requirements, projects, links, warnings } = this.comments;

        return [requirements, projects, links, warnings].some(items => items.length > 0);
    }

    /** Ver `createTargetLocator`. El código sólo se analiza si hay enlaces. */
    locateTarget(commentEndOffset) {
        this.#locateTarget ??= createTargetLocator(this.text);

        return this.#locateTarget(commentEndOffset);
    }
}

/**
 * Conserva cada archivo leído mientras su texto no cambie, para que volver a
 * cargar un proyecto al escribir sólo analice el documento editado.
 */
export class RequirementSourceCache {
    #sources = new Map();
    // De qué versión del archivo es cada texto. Sin marca, hay que volver a leerlo.
    #stamps = new Map();

    /**
     * @param {string|null} sourceId null si el documento no está guardado
     * @param {string} text
     * @returns {RequirementSource}
     */
    read(sourceId, text) {
        const cached = this.#sources.get(sourceId);

        if (cached?.text === text) {
            return cached;
        }

        if (this.#sources.size >= MAX_SOURCES) {
            this.#sources.clear();
            this.#stamps.clear();
        }

        const source = new RequirementSource(text);
        this.#sources.set(sourceId, source);
        this.#stamps.delete(sourceId);

        return source;
    }

    /**
     * Lo mismo, pero leyendo el archivo, y sólo si cambió desde la última vez.
     *
     * @param {string} sourceId
     * @param {import("../language/linking/SourceResolver.js").SourceResolver} resolver
     * @returns {Promise<RequirementSource>}
     */
    async load(sourceId, resolver) {
        const read = resolver.readIfChanged == null
            ? { text: resolver.read(sourceId), stamp: null }
            : await resolver.readIfChanged(sourceId, this.#stamps.get(sourceId) ?? null);

        if (read == null) {
            return this.#sources.get(sourceId);
        }

        const source = this.read(sourceId, read.text);

        if (read.stamp == null) {
            this.#stamps.delete(sourceId);
        } else {
            this.#stamps.set(sourceId, read.stamp);
        }

        return source;
    }
}
