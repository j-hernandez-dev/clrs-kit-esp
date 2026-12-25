import { tryParseSource } from "../LanguageFrontend.js";

const MAXIMUM_FILES = 32;

/**
 * Los archivos incluidos ya analizados, mientras su texto no cambie: el editor
 * enlaza el programa con cada cambio del documento que los incluye. Los árboles se
 * comparten entre programas, así que nadie los modifica.
 */
export class ParsedSources {
    #files = new Map();

    /** @param {typeof tryParseSource} [parse] */
    constructor(parse = tryParseSource) {
        this.parseSource = parse;
    }

    /** @type {typeof tryParseSource} */
    parse = (sourceCode, options) => {
        const { sourceId } = options;
        const known = this.#files.get(sourceId);
        const file = known?.sourceCode === sourceCode
            ? known
            : { sourceCode, result: this.parseSource(sourceCode, options) };

        // El último usado queda al final: sale el que lleva más tiempo sin usarse.
        this.#files.delete(sourceId);
        this.#files.set(sourceId, file);

        if (this.#files.size > MAXIMUM_FILES) {
            this.#files.delete(this.#files.keys().next().value);
        }

        return file.result;
    };
}
