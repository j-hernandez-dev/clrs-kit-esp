import { sourcePathKey } from "../../src/api/host/language.js";

/**
 * La última cobertura de cada archivo, mientras dure la ventana. La publica el
 * panel de pruebas y la muestra el diagrama.
 *
 * @typedef {Readonly<{
 *   revision: number, sourcePath: string, documentVersion: number|null, coverage: any
 * }>} CoverageSnapshot `documentVersion` es la del documento que se ejecutó.
 */
export class TestCoverageStore {
    #snapshots = new Map();
    #listeners = new Set();
    #revision = 0;

    /** @returns {CoverageSnapshot} */
    publish({ sourcePath, documentVersion = null, coverage }) {
        const snapshot = Object.freeze({ revision: ++this.#revision, sourcePath, documentVersion, coverage });

        this.#snapshots.set(sourcePathKey(sourcePath), snapshot);
        for (const listener of this.#listeners) {
            try {
                listener(snapshot);
            } catch {
                // Una vista con problemas no impide que las demás se enteren.
            }
        }

        return snapshot;
    }

    /** @returns {CoverageSnapshot|null} */
    getSnapshot(sourcePath) {
        return this.#snapshots.get(sourcePathKey(sourcePath)) ?? null;
    }

    subscribe(listener) {
        this.#listeners.add(listener);

        return Object.freeze({ dispose: () => { this.#listeners.delete(listener); } });
    }

    dispose() {
        this.#snapshots.clear();
        this.#listeners.clear();
    }
}
