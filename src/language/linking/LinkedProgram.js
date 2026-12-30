import { ASTFactory } from "../../ast/utils/ASTFactory.js";
import { IncludeError } from "../../errors/IncludeError.js";
import { normalizeSourcePath, relativeSourcePath, sourceBaseName, sourceDirectory } from "./SourcePaths.js";

/** Un programa de varios archivos. Sus unidades están en orden de ejecución. */
export class LinkedProgram {

    #units;

    #order;

    constructor({ rootId, units, errors }) {
        this.rootId = rootId;
        this.#units = new Map(units.map(unit => [unit.id, unit]));
        this.#order = new Map(units.map((unit, index) => [unit.id, index]));
        this.units = Object.freeze(units);
        this.errors = Object.freeze(errors);
        this.root = this.#units.get(rootId);
        this.ast = combinePrograms(this.root, units);
        this.displayOptions = Object.freeze({
            rootSourceId: rootId,
            sourceName: sourceId => this.sourceName(sourceId)
        });

        Object.freeze(this);
    }

    get ok() {
        return this.errors.length === 0 && this.ast != null;
    }

    unit(sourceId) {
        return this.#units.get(sourceId) ?? null;
    }

    /** Archivos cuyos nombres puede usar `sourceId`, incluido él mismo. */
    visibleFrom(sourceId) {
        return this.unit(sourceId)?.visible ?? new Set();
    }

    /** Bibliotecas cuyos nombres puede usar `sourceId`. */
    librariesFrom(sourceId) {
        return this.unit(sourceId)?.libraries ?? new Set();
    }

    /** Posición del archivo en el orden de ejecución, o -1 si no está. */
    orderOf(sourceId) {
        return this.#order.get(sourceId) ?? -1;
    }

    /**
     * Inclusión del archivo analizado por la que se llegó a `sourceId`: ahí
     * se muestran los problemas de ese archivo. null para el propio archivo.
     */
    entryOf(sourceId) {
        return this.unit(sourceId)?.entry ?? null;
    }

    /**
     * Dónde chocan dos archivos que no se ven entre sí: el primer archivo, en
     * orden de ejecución, que ve a ambos, y su inclusión por la que llega al
     * que se carga después.
     *
     * @returns {{ sourceId: string, include: any }|null}
     */
    collisionSite(firstId, secondId) {
        const [, later] = [firstId, secondId]
            .sort((left, right) => this.orderOf(left) - this.orderOf(right));

        for (const unit of this.units) {
            if (!unit.visible?.has(firstId) || !unit.visible.has(secondId)) {
                continue;
            }

            const record = unit.includes.find(item =>
                item.status === "linked" &&
                this.visibleFrom(item.targetId).has(later)
            );

            return record == null
                ? null
                : { sourceId: unit.id, include: record.node };
        }

        return null;
    }

    /** Nombre del archivo respecto de la carpeta del archivo analizado. */
    sourceName(sourceId) {
        return relativeSourcePath(
            sourceDirectory(this.rootId),
            sourceId
        );
    }

    /**
     * Tabla de archivos del JavaScript generado y del depurador: las
     * identidades en orden de ejecución y sus nombres relativos al archivo
     * analizado. Un nombre nunca es una ruta absoluta: si un archivo está en
     * otra unidad, se usa solo su nombre. Las ubicaciones de un archivo
     * incluido llevan su posición en esta tabla (`sourceIndex`).
     */
    get runtimeSources() {
        const ids = this.units.map(unit => unit.id);
        const names = ids.map(id => {
            const name = this.sourceName(id);

            return normalizeSourcePath(name) == null
                ? name
                : sourceBaseName(id);
        });

        return Object.freeze({
            rootId: this.rootId,
            ids: Object.freeze(ids),
            names: Object.freeze(names)
        });
    }

    /**
     * Archivos de los que depende el resultado, aparte del analizado: los
     * enlazados y los que se buscaron sin encontrarse, que pueden aparecer.
     */
    get dependencies() {
        const ids = new Set();

        for (const unit of this.units) {
            if (unit.id !== this.rootId) {
                ids.add(unit.id);
            }

            for (const record of unit.includes) {
                if (record.targetId == null && record.candidate != null) {
                    ids.add(record.candidate);
                }
            }
        }

        return [...ids];
    }

    /** Un solo error para quien necesita lanzar, o null si no hay errores. */
    toError() {
        if (this.errors.length === 0) {
            return null;
        }

        return this.errors.every(error => error instanceof IncludeError)
            ? IncludeError.aggregate(this.errors)
            : this.errors[0];
    }
}

/**
 * El programa completo: las instrucciones de cada archivo en orden de
 * ejecución, y sus estructuras. Conserva la cabecera y la ubicación del archivo
 * analizado.
 */
function combinePrograms(root, units) {
    if (root?.ast == null) {
        return null;
    }

    return ASTFactory.program(
        units.flatMap(unit => unit.ast?.statements ?? []),
        root.ast.location,
        root.ast.includes,
        units.flatMap(unit => unit.ast?.structures ?? [])
    );
}
