/** Una carga exitosa se comparte; un fallo no envenena las cargas posteriores. */
export class BrokerPersistenceQueue {
    #tail = Promise.resolve();
    #initialization = null;

    initialize(load) {
        if (this.#initialization == null) {
            const attempt = this.run(load);
            this.#initialization = attempt;
            void attempt.catch(() => {
                if (this.#initialization === attempt) { this.#initialization = null; }
            });
        }
        return this.#initialization;
    }

    run(operation) {
        const result = this.#tail.then(operation);
        this.#tail = result.then(() => undefined, () => undefined);
        return result;
    }
}
