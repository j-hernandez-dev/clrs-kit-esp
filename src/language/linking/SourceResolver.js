import { normalizeSourcePath } from "./SourcePaths.js";

/**
 * @typedef {object} SourceResolver
 * Puerto con el que el enlazador obtiene los archivos incluidos. Es síncrono:
 * el análisis del editor también lo es.
 *
 * @property {(path: string) => string|null} canonicalize
 * Recibe una ruta normalizada (ver `SourcePaths.js`) y devuelve la identidad
 * del archivo, también normalizada, o null si no existe como archivo. Dos
 * rutas del mismo archivo deben dar la misma identidad: la ruta real, o la que
 * usa el editor si abrió el proyecto por un enlace, con las mayúsculas del disco
 * cuando el sistema no las distingue.
 * @property {(sourceId: string) => string} read
 * Devuelve el texto del archivo; lanza un error si no puede leerlo.
 * @property {(sourceId: string, stamp: string|null) => Promise<{ text: string, stamp: string|null }|null>} [readIfChanged]
 * El texto y una marca de esa versión, o null si sigue siendo la de `stamp`. Es
 * para leer muchos archivos sin detener lo demás; el enlazador no lo usa.
 * @property {(directory: string) => Promise<{ files: string[], directories: string[] }>} [listDirectory]
 * Contenido directo de una carpeta normalizada, que termina en «/» como las
 * que devuelve. No sigue enlaces simbólicos, y una carpeta que no se puede
 * leer está vacía. Es asíncrono porque sirve para recorrer un proyecto; el
 * enlazador no lo usa.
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

    async listDirectory(directory) {
        const files = [];
        const directories = new Set();

        for (const { id } of this.#files.values()) {
            if (this.#key(id).startsWith(this.#key(directory))) {
                const [name, ...rest] = id.slice(directory.length).split("/");

                if (rest.length === 0) {
                    files.push(directory + name);
                } else {
                    directories.add(`${directory}${name}/`);
                }
            }
        }

        return { files, directories: [...directories] };
    }

    #key(path) {
        return this.#caseInsensitive
            ? path.toLowerCase()
            : path;
    }
}
