import { isDeepStrictEqual } from "node:util";
import { requirePort } from "../../src/api/shared/application.js";

const storageQueues = new WeakMap();

/**
 * VS Code comparte un Memento para todas las claves del perfil. Serializa
 * sus escrituras y restaura el valor anterior si un update rechazado dejó
 * el valor candidato en la caché. Ninguna otra clave de BROKER.95 se
 * escribe mientras esa recuperación siga pendiente.
 */
class BrokerMementoWrites {
    #tail = Promise.resolve();
    #rollback = null;

    constructor(memento) {
        this.memento = memento;
    }

    read(key) {
        return this.#run(() => this.memento.get(key));
    }

    write(key, snapshot) {
        return this.#run(async () => {
            const previous = this.memento.get(key);

            try {
                await this.memento.update(key, snapshot);
            } catch (error) {
                this.#rollback = { key, previous, snapshot };
                try { await this.#repair(false); }
                catch { /* Reintenta antes de la próxima operación. Se conserva el error original. */ }
                throw error;
            }
        });
    }

    #run(operation) {
        const result = this.#tail.then(async () => {
            await this.#repair();
            return operation();
        });
        this.#tail = result.then(() => undefined, () => undefined);
        return result;
    }

    async #repair(retry = true) {
        if (this.#rollback == null) { return; }
        const { key, previous, snapshot } = this.#rollback;
        const current = this.memento.get(key);
        const unchanged = isDeepStrictEqual(current, previous);
        if (unchanged ? retry : isDeepStrictEqual(current, snapshot)) {
            await this.memento.update(key, previous);
        }
        this.#rollback = null;
    }
}

export class VSCodeGlobalStateBrokerSnapshotRepository {
    constructor(globalState, { key, corruptKey, format, quarantineData }) {
        const memento = requirePort(globalState, "extensionContext.globalState", ["get", "update"]);
        let storage = storageQueues.get(memento);
        if (storage == null) {
            storage = new BrokerMementoWrites(memento);
            storageQueues.set(memento, storage);
        }
        Object.assign(this, { storage, key, corruptKey, format, quarantineData });
    }

    read() {
        return this.storage.read(this.key);
    }

    write(snapshot) {
        return this.storage.write(this.key, snapshot);
    }

    quarantine(snapshot, errorCode) {
        return this.storage.write(this.corruptKey, Object.freeze({
            format: this.format,
            formatVersion: 1,
            errorCode,
            ...this.quarantineData(snapshot)
        }));
    }
}
