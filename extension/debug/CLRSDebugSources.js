import path from "node:path";
import { NodeSourceResolver } from "../../src/api/host/execution.js";
import { linkProgram, sourcePathKey } from "../../src/api/host/language.js";

/**
 * Archivos del programa que se depura y su posición en la tabla del runtime.
 *
 * VS Code envía los breakpoints antes de que el programa corra, así que la
 * tabla se calcula al iniciar, enlazando el programa igual que lo hace la CLI.
 * `resolver` lee los mismos textos que se ejecutan y nombra los archivos como el
 * editor. Las ubicaciones de un archivo incluido llevan su `sourceIndex`; las
 * del programa principal no lo indican.
 */
export class CLRSDebugSources {

    constructor(program, { resolver = new NodeSourceResolver(), link = linkProgram } = {}) {
        this.program = String(program ?? "");

        const programPath = path.resolve(this.program);
        let table = null;

        try {
            table = link({ sourceId: programPath, resolver }).runtimeSources;
        } catch {
            // Sin poder leerlo, el programa se depura como un solo archivo.
            table = null;
        }

        this.ids = table?.ids ?? [];
        this.rootKeys = new Set(
            [programPath, table?.rootId]
                .filter(Boolean)
                .map(sourcePathKey)
                .filter(Boolean)
        );
        this.indexByKey = new Map(
            this.ids.map((id, index) => [sourcePathKey(id), index])
        );
    }

    /**
     * Archivo de un breakpoint: `{ sourceIndex: null }` para el programa,
     * `{ sourceIndex }` para un archivo incluido, o null si no es parte del
     * programa.
     */
    lookup(sourcePath) {
        if (typeof sourcePath !== "string" || sourcePath === "") {
            return null;
        }

        const key = sourcePathKey(path.resolve(sourcePath));

        if (this.rootKeys.has(key)) {
            return { sourceIndex: null };
        }

        const index = this.indexByKey.get(key);

        return index == null ? null : { sourceIndex: index };
    }

    /** Ruta del archivo de una ubicación del runtime. */
    pathOf(sourceIndex) {
        const id = Number.isInteger(sourceIndex)
            ? this.ids[sourceIndex]
            : null;

        return id == null ? this.program : path.normalize(id);
    }
}
