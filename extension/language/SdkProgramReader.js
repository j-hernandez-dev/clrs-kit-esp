import { ProgramAnalysis } from "../../src/api/host/language.js";

/** Cuántos árboles de archivos incluidos se guardan: los últimos que se usaron. */
const MAXIMUM_TREES = 64;

/**
 * Lee programas con el CLRS SDK de esta ventana. De lo que contesta parten los diagramas, los requisitos y la complejidad.
 *
 * Cada petición lleva su texto, así que la respuesta es siempre de ese texto y no hace falta que esté abierto. Todas fallan si no
 * hay un SDK que sirva, con el mismo error que da al buscarlo.
 */
export class SdkProgramReader {
    #server;
    /** Los árboles de los archivos incluidos, por la marca que les da el SDK. No cambian mientras se escribe en el documento. */
    #trees = new Map();

    /** @param {import("./LanguageServer.js").LanguageServer} server */
    constructor(server) {
        this.#server = server;
    }

    /**
     * Un documento y los archivos que incluye.
     *
     * @param {string} sourceCode
     * @param {{ uri: string, signal?: AbortSignal|null }} document
     */
    async analyze(sourceCode, { uri, signal = null }) {
        const known = new Map(this.#trees);
        const { files, ...program } = await this.#ask("clrs/program", {
            textDocument: { uri }, text: sourceCode, known: [...known.keys()]
        }, signal);

        return new ProgramAnalysis({
            ...program,
            files: files.map(({ mark = null, tree = known.get(mark), ...file }) => {
                if (mark !== null) { this.#remember(mark, tree); }

                return { ...file, tree };
            })
        });
    }

    #remember(mark, tree) {
        this.#trees.delete(mark);
        this.#trees.set(mark, tree);
        if (this.#trees.size > MAXIMUM_TREES) { this.#trees.delete(this.#trees.keys().next().value); }
    }

    /**
     * El árbol de un texto, sin mirar lo que incluye, o por qué no se puede leer.
     *
     * @param {string} sourceCode
     * @param {{ isFragment?: boolean }} [options] `isFragment`: si son unas líneas de un programa, con su sangría
     * @returns {Promise<{ ast: any|null, problems: readonly { code: string, message: string, location: any|null }[] }>}
     */
    async readTree(sourceCode, { isFragment = false } = {}) {
        const { tree, problems } = await this.#ask("clrs/tree", { text: sourceCode, isFragment });

        return { ast: tree, problems };
    }

    /**
     * En qué función está el código de cada línea, también si el texto tiene errores.
     *
     * @returns {Promise<readonly [line: number, functionName: string|null][]>} cada una vale hasta la siguiente
     */
    readFunctions(sourceCode) {
        return this.#ask("clrs/functions", { text: sourceCode });
    }

    /** @returns {Promise<readonly [line: number, column: number, length: number, kind: string][]>} las palabras con color */
    readWords(sourceCode) {
        return this.#ask("clrs/words", { text: sourceCode });
    }

    async #ask(method, params, signal = null) {
        // Al abrir VS Code se puede pedir algo antes de que haya servidor.
        await this.#server.whenSettled();

        return this.#server.request(method, params, signal == null ? null : toToken(signal));
    }
}

function toToken(signal) {
    return {
        onCancellationRequested(listener) {
            signal.addEventListener("abort", listener, { once: true });

            return { dispose: () => { signal.removeEventListener("abort", listener); } };
        }
    };
}
