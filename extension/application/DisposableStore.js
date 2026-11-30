export class DisposableStore {

    #registered = new WeakSet();

    constructor() {
        this.resources = [];
        this.disposed = false;
    }

    add(...resources) {
        for (const resource of resources) {
            if (
                !resource ||
                (typeof resource !== "object" && typeof resource !== "function") ||
                typeof resource.dispose !==
                    "function"
            ) {
                continue;
            }

            if (this.#registered.has(resource)) { continue; }
            this.#registered.add(resource);

            if (this.disposed) {
                resource.dispose();
                continue;
            }

            this.resources.push(resource);
        }

        return resources.at(-1) ?? null;
    }

    dispose() {
        if (this.disposed) {
            return;
        }

        this.disposed = true;
        const resources = this.resources.splice(0).reverse();
        const errors = [];
        for (const resource of resources) {
            try {
                resource.dispose();
            } catch (error) {
                errors.push(error);
            }
        }

        if (errors.length > 0) {
            throw new AggregateError(errors, "CLRS could not dispose all resources cleanly.");
        }
    }
}

/** Adopta cada registro antes de adquirir el siguiente. */
export function trackDisposable(lifecycle, resource) {
    lifecycle.add(resource);
    return resource;
}

/** Construye un grupo que todavía no se ha entregado a su propietario. */
export function createDisposableGroup(register) {
    const lifecycle = new DisposableStore();
    try {
        register(lifecycle);
        return lifecycle;
    } catch (error) {
        try {
            lifecycle.dispose();
        } catch (cleanupError) {
            throw new AggregateError([error, cleanupError], "CLRS resource registration failed.", { cause: error });
        }
        throw error;
    }
}
