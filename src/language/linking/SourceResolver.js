import { normalizeSourcePath } from "./SourcePaths.js";

/**
 * @typedef {object} SourceResolver
 * Puerto con el que el enlazador obtiene los archivos incluidos. Es síncrono:
 * el análisis del editor también lo es.
 *
 * @property {(path: string) => string|null} canonicalize
 * Recibe una ruta normalizada (ver `SourcePaths.js`) y devuelve la identidad
 * del archivo, también normalizada, o null si no existe como archivo. Dos
 * rutas del mismo archivo deben dar la misma identidad: la ruta real, con las
 * mayúsculas del disco cuando el sistema no las distingue.
 * @property {(sourceId: string) => string} read
 * Devuelve el texto del archivo; lanza un error si no puede leerlo.
 */

/**
 * Resolutor en memoria, para pruebas y para fuentes que ya tiene quien llama.
 * Con `caseInsensitive` se comporta como un disco de Windows o macOS.
 */
export class MemorySourceResolver {

    #files = new Map();
    #caseInsensitive;

    /**
     * @param {Record<string, string>|Map<string, string>} files
     * rutas absolutas y su texto
     * @param {{ caseInsensitive?: boolean }} [options]
     */
    constructor(files = {}, { caseInsensitive = false } = {}) {
        this.#caseInsensitive = caseInsensitive;

        const entries = files instanceof Map
            ? files.entries()
            : Object.entries(files);

        for (const [path, text] of entries) {
            const normalized = normalizeSourcePath(path);

            if (normalized == null) {
                throw new TypeError(`La ruta en memoria debe ser absoluta: ${path}`);
            }

            this.#files.set(this.#key(normalized), { id: normalized, text });
        }
    }

    canonicalize(path) {
        const normalized = normalizeSourcePath(path);

        return normalized == null
            ? null
            : this.#files.get(this.#key(normalized))?.id ?? null;
    }

    read(sourceId) {
        const entry = this.#files.get(this.#key(sourceId));

        if (entry == null || typeof entry.text !== "string") {
            throw new Error(`No existe el archivo en memoria: ${sourceId}`);
        }

        return entry.text;
    }

    #key(path) {
        return this.#caseInsensitive
            ? path.toLowerCase()
            : path;
    }
}
