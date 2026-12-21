import {
    canonicalSource,
    includesSource,
    relativeSourcePath,
    sourceDirectory
} from "../../src/api/host/language.js";

/**
 * Ruta de migas del diagramador: los archivos por los que se llegó al que
 * muestra el panel, `main.clrs › util.clrs › base.clrs`.
 *
 * Cada paso existe porque el anterior incluye al siguiente. Si eso deja de
 * ser cierto, o el archivo desaparece, la ruta se muestra recortada desde ahí
 * y vuelve a estar completa si la inclusión regresa (por ejemplo, al mover
 * una línea con cortar y pegar). El último paso es siempre el documento del
 * panel.
 */
export class DiagramIncludeTrail {

    constructor(sourceResolver = null) {
        this.resolver = sourceResolver;
        this.entries = [];
    }

    /** Un diagrama recién abierto no tiene por dónde volver. */
    start(document) {
        this.entries = [this.createEntry(document)];
    }

    /** Se abrió una inclusión del último paso. */
    push(document) {
        const entry = this.createEntry(document);
        const steps = this.visibleEntries();
        // Solo un ciclo de inclusiones regresa a un archivo ya visitado.
        const visited = steps.findIndex(step =>
            step.sourceId != null && step.sourceId === entry.sourceId);

        this.entries = [
            ...(visited < 0 ? steps : steps.slice(0, visited)),
            entry
        ];
    }

    /** Se volvió a un paso anterior: se descarta lo que sigue. */
    returnTo(step, document) {
        this.entries = [
            ...this.entries.slice(this.firstVisibleStep(), step),
            this.createEntry(document)
        ];
    }

    clear() {
        this.entries = [];
    }

    /** Archivo de un paso al que se puede volver, o null. */
    findPrevious(step) {
        return step >= this.firstVisibleStep() && step < this.entries.length - 1
            ? this.entries[step]
            : null;
    }

    /** Archivos de los que depende la ruta, sin contar el del panel. */
    get previousSources() {
        return this.entries.slice(0, -1).map(entry => entry.sourceId);
    }

    /**
     * Pasos para la vista. `step` no cambia mientras el panel siga en el
     * mismo documento; `path` es relativa al primer archivo de la ruta.
     */
    describe() {
        const first = this.entries[0]?.sourceId;
        const offset = this.firstVisibleStep();

        return this.visibleEntries().map((entry, index) => ({
            step: offset + index,
            name: entry.name,
            path: first == null || entry.sourceId == null
                ? entry.name
                : relativeSourcePath(sourceDirectory(first), entry.sourceId)
        }));
    }

    visibleEntries() {
        return this.entries.slice(this.firstVisibleStep());
    }

    firstVisibleStep() {
        let step = Math.max(0, this.entries.length - 1);

        while (
            step > 0 &&
            includesSource(this.resolver, this.entries[step - 1].sourceId, this.entries[step].sourceId)
        ) {
            step -= 1;
        }

        return step;
    }

    createEntry(document) {
        return Object.freeze({
            name: document.fileName ?? "",
            sourceId: this.resolver == null || !document.filePath
                ? null
                : canonicalSource(this.resolver, document.filePath)
        });
    }
}
