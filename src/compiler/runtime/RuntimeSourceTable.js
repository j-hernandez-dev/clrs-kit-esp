/**
 * Tabla de archivos de un programa enlazado que consulta la instrumentación.
 * Las ubicaciones de los archivos incluidos se identifican con su índice; las
 * del archivo principal, y las de un programa de un solo archivo, no lo llevan.
 */
export class RuntimeSourceTable {

    /** @param {{ rootId: string, ids: ReadonlyArray<string> }|null} [sources] */
    constructor(sources = null) {
        this.rootId = sources?.rootId ?? null;
        this.indexById = new Map(
            (sources?.ids ?? []).map((id, index) => [id, index])
        );
    }

    /** Índice del archivo incluido, o null si la ubicación es del principal. */
    indexOf(location) {
        const sourceId = location?.sourceId;

        return sourceId == null || sourceId === this.rootId
            ? null
            : this.indexById.get(sourceId) ?? null;
    }

    isIncluded(location) {
        return this.indexOf(location) != null;
    }
}
