import { createCoveragePoint, CoverageKind } from "../../runtime/CoveragePoint.js";
import { RuntimeSourceTable } from "./RuntimeSourceTable.js";

/**
 * Mide qué código ejecuta una prueba. Fuera de las pruebas no se mide nada, y
 * el programa generado no lleva contadores.
 *
 * Cada punto medido es un contador en la memoria del proceso, y no un aviso en
 * la traza: no tiene límite, no escribe en el disco y cuesta muy poco. Lo que
 * no se mide no emite nada. La lista de puntos se forma al emitirlos, así que
 * incluye también los que ninguna prueba alcanza.
 */
export class TestCoverageInstrumentation {
    #points = new Map();

    /**
     * @param {{
     *   programKey: string, sources?: { rootId: string, ids: ReadonlyArray<string> }|null,
     *   measures?: ((location: any) => boolean)|null
     * }} options
     * `measures` dice si se mide el código de una ubicación. Sin ella no se mide nada.
     */
    constructor({ programKey, sources = null, measures = null }) {
        this.programKey = programKey;
        this.sources = new RuntimeSourceTable(sources);
        this.measures = measures ?? (() => false);
    }

    /** Los puntos en el orden de sus contadores; `sourceIndex` es null en el archivo principal. */
    get points() {
        return Object.freeze([...this.#points.values()].map(({ point }) => point));
    }

    markStatement(location) {
        return this.#mark(CoverageKind.STATEMENT, location);
    }

    markFunction(declaration) {
        return this.#mark(CoverageKind.FUNCTION, declaration?.location, declaration?.identifier?.name);
    }

    wrapBranch(expression, location) {
        return this.#wrap(CoverageKind.BRANCH, expression, location);
    }

    wrapLoop(expression, location) {
        return this.#wrap(CoverageKind.LOOP, expression, location);
    }

    #mark(kind, location, name) {
        const index = this.#register(kind, location, name);

        return index == null ? "" : `countTestCoverage_${this.programKey}(${index});\n`;
    }

    #wrap(kind, expression, location) {
        const index = this.#register(kind, location);

        return index == null ? expression : `countTestCondition_${this.programKey}(${index}, ${expression})`;
    }

    #register(kind, location, name) {
        const point = this.measures(location) ? createCoveragePoint(kind, location, { name }) : null;

        if (point == null) {
            return null;
        }

        // Dos archivos pueden tener una instrucción en la misma posición.
        const sourceIndex = this.sources.indexOf(location);
        const key = `${sourceIndex ?? ""}|${point.pointId}`;

        if (!this.#points.has(key)) {
            this.#points.set(key, { index: this.#points.size, point: Object.freeze({ ...point, sourceIndex }) });
        }

        return this.#points.get(key).index;
    }
}
