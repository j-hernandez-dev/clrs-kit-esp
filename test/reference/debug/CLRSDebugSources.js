import path from "node:path";
import { findDebugStatements, findDeclaredFunctions, NodeSourceResolver } from "../../../src/api/host/execution.js";
import { linkProgram, sourcePathKey } from "../../../src/api/host/language.js";

/**
 * Archivos del programa que se depura y su posición en la tabla del runtime.
 *
 * VS Code envía los puntos de interrupción antes de que el programa corra, así
 * que la tabla se calcula al iniciar, enlazando el programa igual que lo hace la
 * CLI. `resolver` lee los mismos textos que se ejecutan y nombra los archivos como
 * el editor. Las ubicaciones de un archivo incluido llevan su `sourceIndex`; las
 * del programa principal no lo indican.
 */
export class CLRSDebugSources {
    #linked = null;

    constructor(program, { resolver = new NodeSourceResolver(), link = linkProgram } = {}) {
        this.program = String(program ?? "");

        const programPath = path.resolve(this.program);

        try {
            this.#linked = link({ sourceId: programPath, resolver });
        } catch {
            // Sin poder leerlo, el programa se depura como un solo archivo.
        }

        const table = this.#linked?.runtimeSources ?? null;

        this.ids = table?.ids ?? [];
        this.rootKeys = new Set([programPath, table?.rootId].filter(Boolean).map(sourcePathKey).filter(Boolean));
        this.indexByKey = new Map(this.ids.map((id, index) => [sourcePathKey(id), index]));
    }

    /**
     * Archivo de un punto de interrupción: `{ sourceIndex: null }` para el
     * programa, `{ sourceIndex }` para un archivo incluido, o null si no es parte
     * del programa.
     */
    lookup(sourcePath) {
        if (typeof sourcePath !== "string" || sourcePath === "") { return null; }

        const key = sourcePathKey(path.resolve(sourcePath));

        if (this.rootKeys.has(key)) { return { sourceIndex: null }; }

        const index = this.indexByKey.get(key);

        return index == null ? null : { sourceIndex: index };
    }

    /**
     * La línea donde se detiene de verdad un punto puesto en otra: la de la
     * instrucción que la ocupa o, si no hay ninguna, la de la siguiente.
     *
     * @returns {number|null} null si después no hay ninguna instrucción
     */
    findLine(sourceIndex, line) {
        const ast = this.#unitOf(sourceIndex)?.ast;

        // El programa tiene errores y no llegará a ejecutarse: no hay nada que corregir.
        if (ast == null) { return line; }

        const statements = findDebugStatements(ast);

        return statements.find(({ startLine, endLine }) => startLine <= line && line <= endLine)?.startLine ??
            statements.find(({ startLine }) => startLine > line)?.startLine ?? null;
    }

    /** Las funciones del programa que se ven desde un archivo: sustituyen a las de biblioteca con su nombre. */
    findFunctions(sourceIndex) {
        const visible = this.#linked?.visibleFrom(this.#unitOf(sourceIndex)?.id) ?? new Set();

        return new Set([...visible].flatMap(id => [...findDeclaredFunctions(this.#linked.unit(id)?.ast)]));
    }

    /** Ruta del archivo de una ubicación del runtime. */
    pathOf(sourceIndex) {
        const id = Number.isInteger(sourceIndex) ? this.ids[sourceIndex] : null;

        return id == null ? this.program : path.normalize(id);
    }

    #unitOf(sourceIndex) {
        return sourceIndex == null ? this.#linked?.root : this.#linked?.unit(this.ids[sourceIndex]);
    }
}
