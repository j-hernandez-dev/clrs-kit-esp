import { relativeSourcePath, sourceDirectory } from "./SourcePaths.js";

/** Un programa de varios archivos, como uno solo. */
export class LinkedProgram {
    #units;

    /**
     * @param {string} rootId el archivo que se analiza
     * @param {readonly { id: string, ast: any|null, visible: Set<string>, libraries: Set<string> }[]} units
     * los archivos, en orden de ejecución. `visible`: aquellos cuyos nombres puede usar, y él mismo; `libraries`: lo mismo con las
     * bibliotecas.
     */
    constructor(rootId, units) {
        const { ast: root } = units.find(({ id }) => id === rootId);

        this.#units = new Map(units.map(unit => [unit.id, unit]));
        this.rootId = rootId;
        /** Las instrucciones y las estructuras de todos, con la cabecera y la ubicación del que se analiza. */
        this.ast = {
            ...root,
            structures: units.flatMap(({ ast }) => ast?.structures ?? []),
            statements: units.flatMap(({ ast }) => ast?.statements ?? [])
        };

        Object.freeze(this);
    }

    visibleFrom(sourceId) {
        return this.#units.get(sourceId)?.visible ?? new Set();
    }

    librariesFrom(sourceId) {
        return this.#units.get(sourceId)?.libraries ?? new Set();
    }

    /** Nombre de un archivo respecto de la carpeta del que se analiza. */
    sourceName(sourceId) {
        return relativeSourcePath(sourceDirectory(this.rootId), sourceId);
    }
}
