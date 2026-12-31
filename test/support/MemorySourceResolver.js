import { normalizeSourcePath } from "../../src/language/linking/SourcePaths.js";

/** Los archivos de una prueba, como si estuvieran en el disco. Distingue las mayúsculas. */
export class MemorySourceResolver {
    #files;

    /** @param {Record<string, string>} [files] su texto por su ruta absoluta */
    constructor(files = {}) {
        this.#files = new Map(Object.entries(files).map(([path, text]) => [normalizeSourcePath(path), text]));
    }

    canonicalize(path) {
        const normalized = normalizeSourcePath(path);

        return this.#files.has(normalized) ? normalized : null;
    }

    read(sourceId) {
        const text = this.#files.get(sourceId);

        if (typeof text !== "string") { throw new Error(`No existe el archivo en memoria: ${sourceId}`); }

        return text;
    }

    async listDirectory(directory) {
        const inside = [...this.#files.keys()].filter(path => path.startsWith(directory)).map(path => path.slice(directory.length));

        return {
            files: inside.filter(path => !path.includes("/")).map(name => directory + name),
            directories: [...new Set(inside.filter(path => path.includes("/")).map(path => `${directory}${path.split("/")[0]}/`))]
        };
    }
}
