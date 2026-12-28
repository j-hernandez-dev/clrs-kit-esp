import { includedLibraries, scanVisibleSources } from "../linking/IncludeHeader.js";
import { SourceReading } from "./SourceReading.js";

const DOCUMENTS = new WeakMap();
const MAXIMUM_INCLUDED_FILES = 64;

/**
 * Lee los documentos con los nombres que reciben de sus archivos incluidos. Cada
 * revisión de un documento se lee una vez, y cada archivo incluido, cuando cambia.
 */
export class DocumentReader {
    #included = new Map();

    /** @param {import("../linking/SourceResolver.js").SourceResolver|null} [sourceResolver] */
    constructor(sourceResolver = null) {
        this.sourceResolver = sourceResolver;
    }

    /**
     * `reading` es la lectura del documento y `libraries`, las bibliotecas que ve.
     *
     * @param {{ sourceCode: string, snapshot?: object|null }} document `snapshot` es
     * su análisis: dice dónde está guardado y, si se pudo enlazar, qué incluye.
     * @returns {Readonly<{ reading: SourceReading, libraries: Set<string> }>}
     */
    read({ sourceCode, snapshot = null }) {
        const isCurrent = snapshot?.sourceCode === sourceCode;
        const known = isCurrent ? DOCUMENTS.get(snapshot) : null;

        if (known != null) {
            return known;
        }

        const files = this.#includedFiles(sourceCode, snapshot);
        const document = Object.freeze({
            reading: new SourceReading(sourceCode, this.#namesOf(files), files.map(file => this.#readFile(file).reading)),
            libraries: includedLibraries([{ sourceCode }, ...files])
        });

        if (isCurrent) {
            DOCUMENTS.set(snapshot, document);
        }

        return document;
    }

    /** Los nombres globales de unos archivos. Si dos repiten uno, vale el que se ejecuta antes. */
    #namesOf(files) {
        const names = new Map();

        for (const name of files.flatMap(file => this.#readFile(file).globals)) {
            if (!names.has(name.name)) {
                names.set(name.name, name);
            }
        }

        return names.values();
    }

    #includedFiles(sourceCode, snapshot) {
        const linked = snapshot?.linked;

        if (linked != null) {
            return linked.units
                .filter(({ id }) => id !== linked.rootId)
                .map(unit => ({ id: unit.id, name: linked.sourceName(unit.id), sourceCode: unit.sourceCode }));
        }

        // Con un error de sintaxis no hay enlace: se siguen las cabeceras. Lo que incluye un archivo va antes.
        return scanVisibleSources(sourceCode, {
            sourcePath: snapshot?.sourcePath ?? null,
            resolver: this.sourceResolver
        }).slice(1).reverse();
    }

    /** La lectura de un archivo incluido, y sus nombres globales. */
    #readFile({ id, name, sourceCode }) {
        let file = this.#included.get(id);

        if (file?.sourceCode !== sourceCode || file.name !== name) {
            const reading = new SourceReading(sourceCode);

            file = { name, sourceCode, reading, globals: reading.globals.map(global => placeInFile(global, name)) };
        }

        // El último usado queda al final: se descarta el que lleva más tiempo sin usarse.
        this.#included.delete(id);
        this.#included.set(id, file);

        if (this.#included.size > MAXIMUM_INCLUDED_FILES) {
            this.#included.delete(this.#included.keys().next().value);
        }

        return file;
    }
}

/** Un nombre de otro archivo. Los campos y los métodos de una estructura son de la que se devuelve. */
function placeInFile(name, file) {
    const placed = { ...name, file };

    if (name.fields != null) {
        placed.fields = name.fields.map(field => ({ ...field, owner: placed }));
        placed.methods = name.methods.map(method => ({ ...method, owner: placed }));
    }

    return placed;
}
